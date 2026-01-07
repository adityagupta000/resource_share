// lib/auth/password-validation.ts

export interface PasswordStrength {
  score: number; // 0-5
  isValid: boolean;
  feedback: string[];
}

export interface PasswordRequirements {
  hasMinLength: boolean;
  hasUppercase: boolean;
  hasLowercase: boolean;
  hasNumber: boolean;
  hasSpecialChar: boolean;
}

/**
 * Validates password strength
 * Returns score from 0-5 based on complexity
 */
export function validatePasswordStrength(password: string): PasswordStrength {
  const feedback: string[] = [];
  let score = 0;

  // Check length
  if (password.length >= 8) {
    score++;
  } else {
    feedback.push("At least 8 characters required");
  }

  if (password.length >= 12) {
    score++;
  }

  // Check for uppercase
  if (/[A-Z]/.test(password)) {
    score++;
  } else {
    feedback.push("Add uppercase letters");
  }

  // Check for lowercase
  if (/[a-z]/.test(password)) {
    score++;
  } else {
    feedback.push("Add lowercase letters");
  }

  // Check for numbers
  if (/[0-9]/.test(password)) {
    score++;
  } else {
    feedback.push("Add numbers");
  }

  // Check for special characters
  if (/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(password)) {
    score++;
  } else {
    feedback.push("Add special characters (!@#$%^&*)");
  }

  // Check for common patterns (weak passwords)
  const weakPatterns = [
    /^123/,
    /password/i,
    /qwerty/i,
    /^abc/i,
    /(.)\1{2,}/, // Repeated characters
  ];

  for (const pattern of weakPatterns) {
    if (pattern.test(password)) {
      score = Math.max(0, score - 1);
      feedback.push("Avoid common patterns");
      break;
    }
  }

  const isValid = score >= 4 && password.length >= 8;

  return {
    score: Math.min(score, 5),
    isValid,
    feedback: isValid ? [] : feedback,
  };
}

/**
 * Checks individual password requirements
 * Used for showing real-time requirement checklist in UI
 */
export function checkPasswordRequirements(
  password: string
): PasswordRequirements {
  return {
    hasMinLength: password.length >= 8,
    hasUppercase: /[A-Z]/.test(password),
    hasLowercase: /[a-z]/.test(password),
    hasNumber: /[0-9]/.test(password),
    hasSpecialChar: /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(password),
  };
}

/**
 * Returns a user-friendly strength label
 */
export function getPasswordStrengthLabel(score: number): string {
  if (score <= 1) return "Very Weak";
  if (score === 2) return "Weak";
  if (score === 3) return "Fair";
  if (score === 4) return "Strong";
  return "Very Strong";
}
