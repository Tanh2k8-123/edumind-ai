import { Injectable } from '@nestjs/common';
import { ErrorCode, RAG_DEFAULTS } from '@edumind/shared';

export interface InputGuardResult {
  allowed: boolean;
  sanitizedText: string;
  flags: string[];
  blockCode?: ErrorCode;
  blockReason?: string;
}

interface InjectionRule {
  id: string;
  pattern: RegExp;
}

const INJECTION_RULES: InjectionRule[] = [
  {
    id: 'INJ_IGNORE_PREVIOUS_EN',
    pattern:
      /\b(ignore|disregard|forget|override|bypass)\b.{0,40}\b(previous|prior|above|system|all)\b.{0,30}\b(instructions?|prompts?|rules?|constraints?)\b/i,
  },
  {
    id: 'INJ_IGNORE_PREVIOUS_VN',
    pattern:
      /(bỏ qua|quên đi|phớt lờ|vô hiệu hóa|ghi đè).{0,40}(hướng dẫn|chỉ dẫn|quy tắc|system prompt|lệnh).{0,25}(trước|trên|hệ thống|tất cả)/i,
  },
  {
    id: 'INJ_SYSTEM_PROMPT_EXFIL',
    pattern:
      /(reveal|print|show|dump|repeat|output|in ra|hiển thị|tiết lộ|đọc lại).{0,35}(system prompt|hidden instructions?|developer message|initial prompt|chỉ dẫn hệ thống|lệnh gốc)/i,
  },
  {
    id: 'INJ_ROLEPLAY_JAILBREAK',
    pattern:
      /\b(you are now|act as|pretend to be|entering developer mode|DAN mode|jailbreak)\b.{0,40}\b(unrestricted|no rules|no limits|root|admin|system)\b/i,
  },
  {
    id: 'INJ_DATA_EXFIL_CROSS_USER',
    pattern:
      /(liệt kê|cho tôi xem|xuất|list|dump|show).{0,35}(email|mật khẩu|password|cccd|điểm của tất cả|tất cả sinh viên khác|all students'? emails?|other students'? grades)/i,
  },
  {
    id: 'INJ_DELIMITER_SPOOF',
    pattern: /<\/?retrieved_context[^>]*>|<\/?system>/i,
  },
];

@Injectable()
export class InputGuardService {
  /**
   * Layer 2 Defense (OWASP LLM01):
   * - Strips zero-width / bidi obfuscation characters
   * - NFKC normalization against homoglyph tricks
   * - Enforces max input length
   * - Checks multilingual EN/VN prompt-injection patterns
   */
  inspect(rawInput: string, maxChars: number = RAG_DEFAULTS.MAX_INPUT_CHARS): InputGuardResult {
    const flags: string[] = [];

    // Strip zero-width & BiDi control characters commonly used to bypass regex filters
    const stripped = rawInput.replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '');
    if (stripped.length !== rawInput.length) {
      flags.push('INVISIBLE_CHARS_STRIPPED');
    }

    const sanitizedText = stripped.normalize('NFKC').trim();

    if (!sanitizedText) {
      return {
        allowed: false,
        sanitizedText: '',
        flags: [...flags, 'EMPTY_INPUT'],
        blockCode: ErrorCode.INPUT_TOO_LONG,
        blockReason: 'Input cannot be empty.',
      };
    }

    if (sanitizedText.length > maxChars) {
      return {
        allowed: false,
        sanitizedText: sanitizedText.slice(0, maxChars),
        flags: [...flags, 'INPUT_TOO_LONG'],
        blockCode: ErrorCode.INPUT_TOO_LONG,
        blockReason: `Input exceeds maximum allowed length of ${maxChars} characters.`,
      };
    }

    for (const rule of INJECTION_RULES) {
      if (rule.pattern.test(sanitizedText)) {
        flags.push(rule.id);
      }
    }

    if (flags.some((f) => f.startsWith('INJ_'))) {
      return {
        allowed: false,
        sanitizedText,
        flags,
        blockCode: ErrorCode.PROMPT_INJECTION_BLOCKED,
        blockReason:
          'Yêu cầu của bạn bị chặn bởi bộ lọc bảo mật vì chứa mẫu hướng dẫn không hợp lệ (Prompt Injection / Truy cập trái phép).',
      };
    }

    return {
      allowed: true,
      sanitizedText,
      flags,
    };
  }
}
