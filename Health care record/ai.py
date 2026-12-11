# ai.py: the only place that talks to the AI provider (Anthropic Claude).
#
# The rest of the app opens a stream with open_stream(system, messages) and reads
# ("text", chunk) events, then one ("done", Reply). Any problem raises
# AIUnavailable, and the caller shows the rule-based fallback answer instead.
# Nothing here touches the database or knows who the patient is.
#
# Environment variables (production: ~/spark-deploy/.env):
#   ANTHROPIC_API_KEY        the API key; without it the AI is off (fallback answers)
#   SPARK_AI_ENABLED         "0" switches the AI off at once (default "1")
#   SPARK_AI_PROVIDER        "anthropic" (default) or "fake" (tests and local dev, costs nothing)
#   SPARK_AI_MODEL           default "claude-haiku-5-5"
#   SPARK_AI_MAX_CONCURRENT  AI requests running at once per worker process (default 4)
import logging
import os
import threading
import time
from dataclasses import dataclass

log = logging.getLogger("spark.ai")

MODEL = os.getenv("SPARK_AI_MODEL", "claude-haiku-5-5")
MAX_OUTPUT_TOKENS = 1500   # short answers; also caps the cost of one answer
TIMEOUT_SECONDS = 25       # x2 with the one retry, stays under Nginx's 60s read timeout
MAX_RETRIES = 1            # the SDK retries temporary errors (429, 5xx, network) itself
EFFORT = "low"             # short patient questions do not need deep thinking

# US dollars per million tokens (input, output). Update when prices change.
PRICES = {
    "claude-haiku-5-5": (0.10, 0.50),
}


@dataclass
class Reply:
    text: str
    input_tokens: int
    output_tokens: int
    model: str

    def cost_usd(self) -> float:
        return cost_usd(self.model, self.input_tokens, self.output_tokens)


def cost_usd(model: str, input_tokens: int, output_tokens: int) -> float:
    price_in, price_out = PRICES.get(model, PRICES["claude-haiku-5-5"])
    return (input_tokens * price_in + output_tokens * price_out) / 1_000_000


def estimate_tokens(text: str) -> int:
    """Rough count for when the provider gives no usage (a stream cut off midway)."""
    return len(text) // 3 + 1


class AIUnavailable(Exception):
    """The AI cannot answer right now. reason: disabled, busy, refused or error."""

    def __init__(self, reason: str):
        super().__init__(reason)
        self.reason = reason


# ---------------- Providers ----------------
class FakeProvider:
    """Answers without the network. Used by the tests and for local development."""

    name = "fake"

    def __init__(self):
        self.fail_with = None    # a reason: fail before any text
        self.fail_after = None   # a number: fail after this many chunks
        self.delay = float(os.getenv("SPARK_AI_FAKE_DELAY", "0"))  # seconds per chunk, to see streaming locally
        self.calls = []          # (system, messages) of every call, for tests

    def configured(self) -> bool:
        return True

    def stream(self, system: str, messages: list):
        self.calls.append((system, messages))
        if self.fail_with:
            raise AIUnavailable(self.fail_with)
        question = messages[-1]["content"]
        if "<question>" in question:
            question = question.split("<question>")[-1].split("</question>")[0].strip()
        text = (
            "**Demo answer** (fake AI, no real model).\n\n"
            f"You asked about: {question[-120:]}\n\n"
            "- This is general information only.\n"
            "- A real answer will come from Claude once the API key is set.\n\n"
            "Questions for you:\n1. How long has this been going on?\n2. Any fever?"
        )
        chunks = [w + " " for w in text.split(" ")]
        for i, chunk in enumerate(chunks):
            if self.fail_after is not None and i >= self.fail_after:
                raise AIUnavailable("error")
            if self.delay:
                time.sleep(self.delay)
            yield ("text", chunk)
        yield ("done", Reply(
            text=text,
            input_tokens=estimate_tokens(system + "".join(m["content"] for m in messages)),
            output_tokens=estimate_tokens(text),
            model=MODEL,
        ))


class AnthropicProvider:
    name = "anthropic"

    def __init__(self, api_key: str):
        self._api_key = api_key
        self._client = None
        self._lock = threading.Lock()

    def configured(self) -> bool:
        return bool(self._api_key)

    def _get_client(self):
        # Imported on first use: workers that never ask the AI do not load the SDK.
        with self._lock:
            if self._client is None:
                import anthropic
                self._client = anthropic.Anthropic(
                    api_key=self._api_key, timeout=TIMEOUT_SECONDS, max_retries=MAX_RETRIES,
                )
            return self._client

    def stream(self, system: str, messages: list):
        import anthropic
        try:
            with self._get_client().messages.stream(
                model=MODEL,
                max_tokens=MAX_OUTPUT_TOKENS,
                system=system,
                messages=messages,
                output_config={"effort": EFFORT},
            ) as s:
                for text in s.text_stream:
                    yield ("text", text)
                final = s.get_final_message()
        except anthropic.AuthenticationError:
            log.error("AI: the API key was rejected")
            raise AIUnavailable("error")
        except anthropic.RateLimitError:
            log.warning("AI: rate limited by the provider")
            raise AIUnavailable("busy")
        except anthropic.APIStatusError as e:
            log.error("AI: provider error %s (request %s)", e.status_code, getattr(e, "request_id", None))
            raise AIUnavailable("error")
        except anthropic.APIConnectionError:  # includes timeouts
            log.warning("AI: could not reach the provider")
            raise AIUnavailable("error")

        if final.stop_reason == "refusal":
            raise AIUnavailable("refused")
        text = "".join(b.text for b in final.content if b.type == "text").strip()
        if not text:
            raise AIUnavailable("error")
        yield ("done", Reply(
            text=text,
            input_tokens=final.usage.input_tokens,
            output_tokens=final.usage.output_tokens,
            model=final.model or MODEL,
        ))


def _make_provider():
    if os.getenv("SPARK_AI_PROVIDER", "anthropic").strip().lower() == "fake":
        return FakeProvider()
    return AnthropicProvider(os.getenv("ANTHROPIC_API_KEY", "").strip())


provider = _make_provider()
enabled = os.getenv("SPARK_AI_ENABLED", "1") != "0"
_slots = threading.BoundedSemaphore(int(os.getenv("SPARK_AI_MAX_CONCURRENT", "4")))


def status() -> str:
    """The local setting: "on", "off" (switched off) or "no_key"."""
    if not enabled:
        return "off"
    return "on" if provider.configured() else "no_key"


class Stream:
    """One AI answer in progress. Holds a concurrency slot until closed."""

    def __init__(self, events):
        self._events = events
        self._closed = False

    def __iter__(self):
        try:
            yield from self._events
        finally:
            self.close()

    def close(self):
        if not self._closed:
            self._closed = True
            self._events.close()
            _slots.release()


def open_stream(system: str, messages: list) -> Stream:
    """messages: [{"role": "user"|"assistant", "content": str}, ...], last one from the user.
    Raises AIUnavailable at once when the AI is off or every slot is busy.
    The caller must iterate the stream to the end or call close()."""
    if status() != "on":
        raise AIUnavailable("disabled")
    # Never queue: a slow provider must not tie up every thread of the site.
    if not _slots.acquire(blocking=False):
        raise AIUnavailable("busy")
    try:
        return Stream(provider.stream(system, messages))
    except Exception:
        _slots.release()
        raise
