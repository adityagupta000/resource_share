import argon2 from "argon2-browser"

interface Argon2Config {
  memory: number
  iterations: number
  parallelism: number
  type: 0 | 1 | 2 // 0: Argon2d, 1: Argon2i, 2: Argon2id
}

const ARGON2_CONFIG: Argon2Config = {
  memory: 65536, // 64MB
  iterations: 3,
  parallelism: 4,
  type: 2, // Argon2id
}

export async function hashPasswordArgon2id(password: string): Promise<string> {
  try {
    // Generate random salt (16 bytes)
    const salt = crypto.getRandomValues(new Uint8Array(16))

    const result = await argon2.hash({
      pass: password,
      salt: salt,
      time: ARGON2_CONFIG.iterations,
      mem: ARGON2_CONFIG.memory,
      parallelism: ARGON2_CONFIG.parallelism,
      type: ARGON2_CONFIG.type,
      hashLen: 32,
    })

    // Return hash in PHC format for compatibility
    return result.encoded
  } catch (error) {
    console.error("[v0] Argon2id hashing failed:", error)
    throw new Error("Password hashing failed")
  }
}

export async function verifyPasswordArgon2id(password: string, hash: string): Promise<boolean> {
  try {
    const result = await argon2.verify({
      pass: password,
      encoded: hash,
    })
    return result
  } catch (error) {
    console.error("[v0] Argon2id verification failed:", error)
    return false
  }
}

export function getArgon2Config() {
  return ARGON2_CONFIG
}
