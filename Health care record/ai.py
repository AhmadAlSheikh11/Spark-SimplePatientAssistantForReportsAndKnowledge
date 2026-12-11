# ai.py: the only place that talks to the AI provider (Anthropic Claude).
#
# The rest of the app calls ask(system, messages) and gets a Reply back, or an
# AIUnavailable error, in which case it shows the rule-based fallback answer.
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
        price_in, price_out = PRICES.get(self.model, (0.0, 0.0))
        return (self.input_tokens * price_in + self.output_tokens * price_out) / 1_000_000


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
        self.fail_with = None   # set to a reason to make the next calls fail
        self.calls = []         # (system, messages) of every call, for tests

    def configured(self) -> bool:
        return True

    def ask(self, system: str, messages: list) -> Reply:
        self.calls.append((system, messages))
        if self.fail_with:
            raise AIUnavailable(self.fail_with)
        question = messages[-1]["content"]
        return Reply(
            text=f"[fake AI] General information about: {question[:80]}",
            input_tokens=(len(system) + sum(len(m["content"]) for m in messages)) // 4,
            output_tokens=20,
            model=MODEL,
        )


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

    def ask(self, system: str, messages: list) -> Reply:
        import anthropic
        try:
            resp = self._get_client().messages.create(
                model=MODEL,
                max_tokens=MAX_OUTPUT_TOKENS,
                system=system,
                messages=messages,
                output_config={"effort": EFFORT},
            )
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

        if resp.stop_reason == "refusal":
            raise AIUnavailable("refused")
        text = "".join(b.text for b in resp.content if b.type == "text").strip()
        if not text:
            raise AIUnavailable("error")
        return Reply(
            text=text,
            input_tokens=resp.usage.input_tokens,
            output_tokens=resp.usage.output_tokens,
            model=resp.model or MODEL,
        )


def _make_provider():
    if os.getenv("SPARK_AI_PROVIDER", "anthropic").strip().lower() == "fake":
        return FakeProvider()
    return AnthropicProvider(os.getenv("ANTHROPIC_API_KEY", "").strip())


provider = _make_provider()
enabled = os.getenv("SPARK_AI_ENABLED", "1") != "0"
_slots = threading.BoundedSemaphore(int(os.getenv("SPARK_AI_MAX_CONCURRENT", "4")))


def status() -> str:
    """For /healthz: "on", "off" (switched off) or "no_key"."""
    if not enabled:
        return "off"
    return "on" if provider.configured() else "no_key"


def ask(system: str, messages: list) -> Reply:
    """messages: [{"role": "user"|"assistant", "content": str}, ...], last one from the user."""
    if status() != "on":
        raise AIUnavailable("disabled")
    # Never queue: a slow provider must not tie up every thread of the site.
    if not _slots.acquire(blocking=False):
        raise AIUnavailable("busy")
    try:
        return provider.ask(system, messages)
    finally:
        _slots.release()
