import { useMemo } from 'react';
import { analyzePassword, type PasswordAnalysis } from '../services/cryptoService';

export type PasswordStrength = 0 | 1 | 2 | 3 | 4;

export const usePasswordStrength = (password: string): PasswordAnalysis => {
  return useMemo(() => analyzePassword(password), [password]);
};
