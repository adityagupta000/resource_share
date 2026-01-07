export interface PasswordStrength {
  score: number // 0-5
  isValid: boolean
  feedback: string[]
}

export function validatePasswordStrength(password: string): PasswordStrength {
  const feedback: string[] = []
  let score = 0

  if (password.length >= 8) score++
  else feedback.push("Minimum 8 characters required")

  if (password.length >= 12) score++

  if (/[A-Z]/.test(password)) score++
  else feedback.push("Add uppercase letters")

  if (/[a-z]/.test(password)) score++
  else feedback.push("Add lowercase letters")

  if (/\d/.test(password)) score++
  else feedback.push("Add numbers")

  if (/[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(password)) score++
  else feedback.push("Add special characters")

  if (feedback.length > 0) feedback.pop() // Remove last feedback if all criteria not met

  return {
    score: Math.min(score, 5),
    isValid: password.length >= 8 && /[A-Z]/.test(password) && /[a-z]/.test(password) && /\d/.test(password),
    feedback,
  }
}

export function checkPasswordRequirements(password: string): {
  hasMinLength: boolean
  hasUppercase: boolean
  hasLowercase: boolean
  hasNumber: boolean
  hasSpecialChar: boolean
} {
  return {
    hasMinLength: password.length >= 8,
    hasUppercase: /[A-Z]/.test(password),
    hasLowercase: /[a-z]/.test(password),
    hasNumber: /\d/.test(password),
    hasSpecialChar: /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(password),
  }
}
