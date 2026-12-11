# uploads.py: checks for files patients upload to their record.
#
# The file name can say anything, so the type is decided from the file's own
# first bytes ("magic numbers"). Slides or other documents renamed to .pdf
# or .docx are caught when their inside does not match. Limits per patient
# stop one account from filling the server's disk or database.
import hashlib
import zipfile

ALLOWED_EXTENSIONS = {"png", "jpg", "jpeg", "webp", "gif", "pdf", "txt", "docx"}

MAX_FILES_PER_UPLOAD = 5
MAX_FILES_PER_DAY = 30
MAX_FILES_TOTAL = 300
MAX_STORAGE_BYTES = 100 * 1024 * 1024   # 100 MB per patient
MAX_FILE_BYTES = 15 * 1024 * 1024       # one file
UPLOADS_PER_MINUTE = 3                  # upload requests per patient (and x2 per IP)

# What each extension must really be inside.
EXPECTED = {
    "png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg", "gif": "image/gif",
    "webp": "image/webp", "pdf": "application/pdf", "txt": "text/plain",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
}


def extension(filename: str) -> str:
    return filename.rsplit(".", 1)[1].lower() if "." in filename else ""


def file_size(storage) -> int:
    stream = storage.stream
    stream.seek(0, 2)
    size = stream.tell()
    stream.seek(0)
    return size


def fingerprint(storage) -> str:
    """SHA-256 of the file's content: the same file gives the same value whatever its name."""
    stream = storage.stream
    stream.seek(0)
    h = hashlib.sha256()
    for block in iter(lambda: stream.read(1024 * 1024), b""):
        h.update(block)
    stream.seek(0)
    return h.hexdigest()


def detect_type(storage) -> str | None:
    """The real type of an uploaded file from its content, or None if it is not one we accept."""
    stream = storage.stream
    stream.seek(0)
    head = stream.read(16)
    stream.seek(0)
    if head.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if head.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if head[:6] in (b"GIF87a", b"GIF89a"):
        return "image/gif"
    if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return "image/webp"
    if head.startswith(b"%PDF-"):
        return "application/pdf"
    if head.startswith(b"PK\x03\x04"):
        # .docx, .pptx and .xlsx are all zip files: only a Word document has word/document.xml.
        try:
            with zipfile.ZipFile(stream) as z:
                names = set(z.namelist())
        except zipfile.BadZipFile:
            return None
        finally:
            stream.seek(0)
        if "word/document.xml" in names and not any(n.startswith(("ppt/", "xl/")) for n in names):
            return EXPECTED["docx"]
        return None
    # Plain text: valid UTF-8 with no binary bytes.
    sample = stream.read(64 * 1024)
    stream.seek(0)
    if b"\x00" in sample:
        return None
    try:
        sample.decode("utf-8")
    except UnicodeDecodeError as e:
        if e.start < len(sample) - 4:   # a character cut at the end of the sample is fine
            return None
    return "text/plain"


def check(storage) -> tuple[str | None, str | None]:
    """(real mime type, None) when the file is acceptable, else (None, error message)."""
    name = storage.filename or ""
    ext = extension(name)
    if ext not in ALLOWED_EXTENSIONS:
        return None, f"File type not allowed: {name}"
    if file_size(storage) > MAX_FILE_BYTES:
        return None, f"File too large: {name} (max 15MB)."
    if file_size(storage) == 0:
        return None, f"File is empty: {name}"
    real = detect_type(storage)
    if real != EXPECTED[ext]:
        return None, f"This file is not a real {ext.upper()} file: {name}"
    return real, None
