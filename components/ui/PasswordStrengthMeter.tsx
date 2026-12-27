import React from 'react';
import type { PasswordAnalysis } from '../../services/cryptoService';

interface PasswordStrengthMeterProps {
  analysis: PasswordAnalysis;
}

const scoreColors = ['var(--err)', 'var(--err)', 'var(--warn)', 'var(--ok)', 'var(--ok)'];

export const PasswordStrengthMeter: React.FC<PasswordStrengthMeterProps> = ({ analysis }) => {
  const color = scoreColors[analysis.score];
  const filled = analysis.score === 0 ? 1 : analysis.score;

  return (
    <div>
      <div className="strength-track" aria-hidden="true">
        {[0, 1, 2, 3].map((idx) => (
          <div
            key={idx}
            className="strength-seg"
            style={{ backgroundColor: idx < filled ? color : undefined }}
          />
        ))}
      </div>
      <div className="strength-meta">
        <span style={{ color }}>{analysis.label}</span>
        <span>{analysis.entropyBits} bits · {analysis.crackTimeLabel}</span>
      </div>
    </div>
  );
};
