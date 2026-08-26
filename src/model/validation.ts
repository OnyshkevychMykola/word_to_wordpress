import type { ValidationMessage } from "./article-ir.js";

/**
 * Thrown for FR-defined fatal conditions (bad metadata, unsupported elements,
 * heading level jumps, etc). Callers of the parser should let this propagate
 * to the CLI, which prints it and exits non-zero. Dry-run/apply must never
 * catch this and silently continue.
 */
export class ImportValidationError extends Error {
  readonly code: string;
  readonly sourceRef?: string;

  constructor(code: string, message: string, sourceRef?: string) {
    super(message);
    this.name = "ImportValidationError";
    this.code = code;
    this.sourceRef = sourceRef;
  }
}

export class WarningCollector {
  readonly warnings: ValidationMessage[] = [];

  warn(code: string, message: string, sourceRef?: string): void {
    this.warnings.push({ severity: "warning", code, message, sourceRef });
  }
}
