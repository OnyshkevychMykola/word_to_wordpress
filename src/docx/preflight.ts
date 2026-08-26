import { createHash } from "node:crypto";
import { extname } from "node:path";
import JSZip from "jszip";
import { ImportValidationError } from "../model/validation.js";

export type PreflightResult = {
  fileName: string;
  byteSize: number;
  sha256: string;
  importedAt: string;
};

/**
 * FR-001: accept only a valid .docx ZIP package; reject .doc/.docm,
 * password-protected, or corrupted files before any content is parsed.
 */
export async function preflightDocx(filePath: string, buffer: Buffer): Promise<PreflightResult> {
  const ext = extname(filePath).toLowerCase();
  if (ext === ".doc") {
    throw new ImportValidationError("unsupported-format", "Legacy .doc files are not supported in version 1.");
  }
  if (ext === ".docm") {
    throw new ImportValidationError("unsupported-format", "Macro-enabled .docm files are not supported in version 1.");
  }
  if (ext !== ".docx") {
    throw new ImportValidationError("unsupported-format", `Expected a .docx file, got "${ext || "(no extension)"}".`);
  }

  // A password-protected .docx is an OLE Compound File wrapper around an
  // "EncryptedPackage" stream, not a plain ZIP - it fails ZIP signature
  // checks below. A corrupted file fails to open or is missing required parts.
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new ImportValidationError(
      "corrupted-or-encrypted",
      "The file could not be opened as a ZIP package. It may be corrupted or password-protected.",
    );
  }

  const contentTypes = zip.file("[Content_Types].xml");
  const document = zip.file("word/document.xml");
  if (!contentTypes || !document) {
    throw new ImportValidationError(
      "corrupted-or-encrypted",
      "The file is missing required OOXML parts ([Content_Types].xml or word/document.xml). " +
        "It may be corrupted or password-protected.",
    );
  }

  return {
    fileName: filePath,
    byteSize: buffer.byteLength,
    sha256: createHash("sha256").update(buffer).digest("hex"),
    importedAt: new Date().toISOString(),
  };
}
