"""Text extraction from PDF, DOCX, and plain text resume files."""

import logging
from io import BytesIO

logger = logging.getLogger("text-extractor")


def extract_text(content: bytes, filename: str) -> str:
    """Extract plain text from a resume file based on its extension."""
    lower = filename.lower()
    if lower.endswith(".pdf"):
        return _extract_pdf(content)
    elif lower.endswith(".docx"):
        return _extract_docx(content)
    elif lower.endswith(".doc"):
        return _extract_docx(content)
    elif lower.endswith((".png", ".jpg", ".jpeg", ".tiff", ".bmp")):
        return _extract_image(content)
    else:
        # Try as plain text but check if it's actually an image/binary
        return content.decode("utf-8", errors="replace")


def _extract_pdf(content: bytes) -> str:
    """Extract text from PDF using pdfplumber (high-quality layout-aware extraction)."""
    try:
        import pdfplumber

        text_parts: list[str] = []
        with pdfplumber.open(BytesIO(content)) as pdf:
            for page in pdf.pages:
                page_text = page.extract_text()
                if page_text:
                    text_parts.append(page_text)
        result = "\n".join(text_parts).strip()
        # If result is very short, it might be a scanned PDF
        if len(result) < 50:
            logger.info("PDF text extraction resulted in minimal text, attempting OCR")
            ocr_text = _extract_image(content, is_pdf=True)
            if len(ocr_text) > len(result):
                return ocr_text
        return result
    except Exception:
        logger.warning("pdfplumber extraction failed, trying fallback")

    # Fallback: PyPDF2
    try:
        from PyPDF2 import PdfReader

        reader = PdfReader(BytesIO(content))
        text_parts = []
        for page in reader.pages:
            page_text = page.extract_text()
            if page_text:
                text_parts.append(page_text)
        return "\n".join(text_parts).strip()
    except Exception:
        logger.warning("PyPDF2 fallback also failed")

    return ""


def _extract_docx(content: bytes) -> str:
    """Extract text from DOCX using python-docx."""
    try:
        from docx import Document

        doc = Document(BytesIO(content))
        paragraphs = [p.text for p in doc.paragraphs if p.text.strip()]
        # Also extract from tables
        for table in doc.tables:
            for row in table.rows:
                for cell in row.cells:
                    if cell.text.strip():
                        paragraphs.append(cell.text.strip())
        return "\n".join(paragraphs).strip()
    except Exception:
        logger.warning("python-docx extraction failed, trying fallback")

    # Fallback: manual XML extraction
    try:
        import re
        import zipfile

        with zipfile.ZipFile(BytesIO(content)) as z:
            if "word/document.xml" in z.namelist():
                xml = z.read("word/document.xml").decode("utf-8")
                return re.sub(r"<[^>]+>", " ", xml).strip()
    except Exception:
        logger.warning("DOCX fallback extraction failed")

def _extract_image(content: bytes, is_pdf: bool = False) -> str:
    """Extract text from images (or scanned PDFs) using Tesseract OCR."""
    try:
        import pytesseract
        from PIL import Image

        if is_pdf:
            from pdf2image import convert_from_bytes
            # Convert PDF pages to images
            images = convert_from_bytes(content)
            text_parts = []
            for img in images:
                text_parts.append(pytesseract.image_to_string(img))
            return "\n".join(text_parts).strip()
        else:
            # Direct image bytes
            img = Image.open(BytesIO(content))
            return pytesseract.image_to_string(img).strip()
    except ImportError:
        logger.warning("OCR libraries (pytesseract, PIL, pdf2image) not available")
    except Exception:
        logger.exception("OCR extraction failed")

    return ""
