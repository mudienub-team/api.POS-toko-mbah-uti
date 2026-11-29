import bcrypt from "bcrypt";
import { config } from "@/config/index.js";

export function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, config.bcrypt.saltRounds);
}

export function comparePassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}
