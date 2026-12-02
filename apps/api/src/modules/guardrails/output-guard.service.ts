import { Injectable } from '@nestjs/common';
import { Citation } from '@edumind/shared';

export interface OutputGuardInput {
  rawAnswer: string;
  retrievedCitations: Citation[];
  allowedStudentCode?: string | null;
  allowPii?: boolean;
}

export interface OutputGuardResult {
  safeAnswer: string;
  verifiedCitations: Citation[];
  flags: string[];
}

const EMAIL_REGEX = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const VN_PHONE_REGEX = /(?:\+84|0)(?:3|5|7|8|9)\d{8}\b/g;
const VN_CCCD_REGEX = /\b0\d{11}\b/g;
const STUDENT_CODE_REGEX = /\bCMC\d{7}\b/gi;
const INLINE_CITATION_REGEX = /\[doc:([a-f0-9-]+),\s*p\.(\d+)\]/gi;

@Injectable()
export class OutputGuardService {
  /**
   * Layer 4 Defense (OWASP LLM02 Sensitive Info Disclosure + Hallucinated Citation Verification):
   * 1. Redacts leaked PII (emails, Vietnamese phone numbers, 12-digit CCCD, other students' codes)
   * 2. Verifies every inline [doc:<id>, p.<page>] citation exists in actually retrieved chunks
   *    and removes fabricated citation tags.
   */
  inspectAndSanitize(input: OutputGuardInput): OutputGuardResult {
    const flags: string[] = [];
    let text = input.rawAnswer;

    if (!input.allowPii) {
      if (EMAIL_REGEX.test(text)) {
        flags.push('PII_EMAIL_REDACTED');
        text = text.replace(EMAIL_REGEX, '[REDACTED_EMAIL]');
      }
      if (VN_PHONE_REGEX.test(text)) {
        flags.push('PII_PHONE_REDACTED');
        text = text.replace(VN_PHONE_REGEX, '[REDACTED_PHONE]');
      }
      if (VN_CCCD_REGEX.test(text)) {
        flags.push('PII_CCCD_REDACTED');
        text = text.replace(VN_CCCD_REGEX, '[REDACTED_ID]');
      }

      text = text.replace(STUDENT_CODE_REGEX, (matched) => {
        if (
          input.allowedStudentCode &&
          matched.toUpperCase() === input.allowedStudentCode.toUpperCase()
        ) {
          return matched;
        }
        flags.push('PII_STUDENT_CODE_REDACTED');
        return '[REDACTED_STUDENT_CODE]';
      });
    }

    // Build lookup set of valid retrieved (documentId, pageNumber)
    const validKeys = new Set<string>();
    const validDocIds = new Set<string>();
    for (const c of input.retrievedCitations) {
      validDocIds.add(c.documentId.toLowerCase());
      validKeys.add(`${c.documentId.toLowerCase()}:${c.pageNumber ?? 1}`);
    }

    const citedDocKeys = new Set<string>();
    text = text.replace(INLINE_CITATION_REGEX, (fullMatch, docId: string, pageStr: string) => {
      const normalizedDoc = docId.toLowerCase();
      const key = `${normalizedDoc}:${Number(pageStr)}`;
      if (validKeys.has(key) || validDocIds.has(normalizedDoc)) {
        citedDocKeys.add(normalizedDoc);
        return fullMatch;
      }
      flags.push('HALLUCINATED_CITATION_REMOVED');
      return '';
    });

    // Prioritize citations actually referenced in text, fallback to top retrieved citations
    const referenced = input.retrievedCitations.filter((c) =>
      citedDocKeys.has(c.documentId.toLowerCase()),
    );
    const verifiedCitations = referenced.length > 0 ? referenced : input.retrievedCitations;

    return {
      safeAnswer: text.replace(/\s{2,}/g, ' ').trim(),
      verifiedCitations,
      flags: Array.from(new Set(flags)),
    };
  }
}
