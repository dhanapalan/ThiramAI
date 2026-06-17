/**
 * File Magic-Bytes Validation Middleware
 *
 * Runs AFTER multer writes the file to disk.
 * Reads the first bytes and verifies they match the declared MIME type.
 * Rejects (and deletes) any file whose content doesn't match its stated type,
 * defending against extension/MIME spoofing.
 *
 * Supported types:
 *   application/pdf       → %PDF  (25 50 44 46)
 *   application/msword    → D0 CF 11 E0  (OLE2 compound doc)
 *   application/vnd.openxmlformats-officedocument.wordprocessingml.document
 *                         → PK (50 4B 03 04) + first ZIP entry must be
 *                            [Content_Types].xml (ECMA-376 §13.2.2)
 */

import { Request, Response, NextFunction } from "express";
import fs from "fs";
import { logger } from "../logger";

// ZIP local file header: 4-byte sig + 22 bytes metadata + filename at offset 30
const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const DOCX_FIRST_ENTRY = "[Content_Types].xml";

// Known magic-byte signatures keyed by MIME type
const MAGIC: Record<string, Buffer> = {
  "application/pdf": Buffer.from([0x25, 0x50, 0x44, 0x46]),
  "application/msword": Buffer.from([0xd0, 0xcf, 0x11, 0xe0]),
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    ZIP_MAGIC,
};

function deleteFile(filePath: string) {
  fs.unlink(filePath, (err) => {
    if (err) logger.warn("fileValidation: could not delete rejected file", { filePath, error: err.message });
  });
}

/** Read the filename of the first ZIP local-file-header entry. */
function readFirstZipEntryName(filePath: string): string | null {
  try {
    // Read enough for the 30-byte header + typical filename
    const headerSize = 30 + DOCX_FIRST_ENTRY.length + 4;
    const buf = Buffer.alloc(headerSize);
    const fd = fs.openSync(filePath, "r");
    const bytesRead = fs.readSync(fd, buf, 0, headerSize, 0);
    fs.closeSync(fd);

    if (bytesRead < 30) return null;
    const fileNameLength = buf.readUInt16LE(26);
    if (30 + fileNameLength > bytesRead) return null;
    return buf.slice(30, 30 + fileNameLength).toString("utf8");
  } catch {
    return null;
  }
}

export function validateFileMagicBytes(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (!req.file) {
    next();
    return;
  }

  const { path: filePath, mimetype } = req.file;
  const expectedMagic = MAGIC[mimetype];

  if (!expectedMagic) {
    deleteFile(filePath);
    res.status(400).json({ error: `Unsupported file type: ${mimetype}` });
    return;
  }

  try {
    const buf = Buffer.alloc(8);
    const fd = fs.openSync(filePath, "r");
    fs.readSync(fd, buf, 0, 8, 0);
    fs.closeSync(fd);

    const actual = buf.subarray(0, expectedMagic.length);
    if (!actual.equals(expectedMagic)) {
      deleteFile(filePath);
      logger.warn("fileValidation: magic-byte mismatch — file rejected", {
        declaredMime: mimetype,
        actualBytes: buf.toString("hex"),
      });
      res.status(400).json({ error: "File content does not match declared type (possible spoofing)" });
      return;
    }

    // Extra check for DOCX: the first ZIP entry must be [Content_Types].xml
    // (ECMA-376 standard). This prevents plain ZIP files from being uploaded.
    if (mimetype === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
      const firstEntry = readFirstZipEntryName(filePath);
      if (firstEntry !== DOCX_FIRST_ENTRY) {
        deleteFile(filePath);
        logger.warn("fileValidation: ZIP rejected as DOCX — first entry is not [Content_Types].xml", {
          firstEntry,
        });
        res.status(400).json({ error: "File content does not match declared type (possible spoofing)" });
        return;
      }
    }

    next();
  } catch (err) {
    deleteFile(filePath);
    logger.error("fileValidation: error reading file bytes", { error: (err as Error).message });
    res.status(500).json({ error: "File validation failed" });
  }
}
