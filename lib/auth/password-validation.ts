// lib/auth/password-validation.ts
/**
 * Password validation utilities with strength checking
 * Enforces security best practices for password creation
 */

export interface PasswordRequirements {
  hasMinLength: boolean;
  hasUppercase: boolean;
  hasLowercase: boolean;
  hasNumber: boolean;
  hasSpecialChar: boolean;
}

export interface PasswordStrength {
  score: number; // 0-5
  isValid: boolean;
  feedback: string[];
}

/**
 * Check individual password requirements
 */
export function checkPasswordRequirements(
  password: string,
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
 * Calculate password strength score
 */
export function validatePasswordStrength(password: string): PasswordStrength {
  const requirements = checkPasswordRequirements(password);
  const feedback: string[] = [];
  let score = 0;

  // Check minimum requirements
  if (!requirements.hasMinLength) {
    feedback.push("Must be at least 8 characters");
  } else {
    score++;
  }

  if (!requirements.hasUppercase) {
    feedback.push("Must include uppercase letters");
  } else {
    score++;
  }

  if (!requirements.hasLowercase) {
    feedback.push("Must include lowercase letters");
  } else {
    score++;
  }

  if (!requirements.hasNumber) {
    feedback.push("Must include numbers");
  } else {
    score++;
  }

  if (!requirements.hasSpecialChar) {
    feedback.push("Must include special characters (!@#$%^&*)");
  } else {
    score++;
  }

  // Bonus points for length
  if (password.length >= 12) score++;
  if (password.length >= 16) score++;

  // Check for common patterns (reduce score)
  const commonPatterns = [
    /^password/i,
    /^12345/,
    /^qwerty/i,
    /^abc123/i,
    /(.)\1{2,}/, // Repeated characters
  ];

  for (const pattern of commonPatterns) {
    if (pattern.test(password)) {
      score = Math.max(0, score - 1);
      feedback.push("Avoid common patterns");
      break;
    }
  }

  const isValid =
    requirements.hasMinLength &&
    requirements.hasUppercase &&
    requirements.hasLowercase &&
    requirements.hasNumber &&
    requirements.hasSpecialChar;

  return {
    score: Math.min(5, score),
    isValid,
    feedback,
  };
}

/**
 * Check if password meets minimum security requirements
 */
export function isPasswordSecure(password: string): boolean {
  const strength = validatePasswordStrength(password);
  return strength.isValid;
}

/**
 * Generate password strength label
 */
export function getPasswordStrengthLabel(score: number): string {
  if (score <= 1) return "Very Weak";
  if (score === 2) return "Weak";
  if (score === 3) return "Fair";
  if (score === 4) return "Strong";
  return "Very Strong";
}

/**
 * Get color class for password strength
 */
export function getPasswordStrengthColor(score: number): string {
  if (score <= 1) return "text-red-600 dark:text-red-400";
  if (score === 2) return "text-orange-600 dark:text-orange-400";
  if (score === 3) return "text-yellow-600 dark:text-yellow-400";
  if (score === 4) return "text-green-600 dark:text-green-400";
  return "text-emerald-600 dark:text-emerald-400";
}
