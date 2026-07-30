import React from 'react';
import { Encoding, getEncodingLabel } from '../utils/encodingDetector';

interface Props {
  value: Encoding;
  detected?: Encoding;
  onChange: (encoding: Encoding) => void;
  className?: string;
}

const ENCODINGS: Encoding[] = ['UTF-8', 'Shift_JIS', 'UTF-16', 'CP932'];

const EncodingSelector: React.FC<Props> = ({ value, detected, onChange, className = '' }) => {
  return (
    <select
      value={value || detected || 'UTF-8'}
      onChange={(e) => onChange(e.target.value as Encoding)}
      className={`bg-gray-800 border border-gray-600 rounded px-2 py-1.5 text-xs text-white w-full ${className}`}
      title="Character encoding ? change to re-decode file"
    >
      {ENCODINGS.map((enc) => (
        <option key={enc} value={enc}>
          {getEncodingLabel(enc)}
          {detected === enc ? ' (Detected)' : ''}
        </option>
      ))}
    </select>
  );
};

export default EncodingSelector;
