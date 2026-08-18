import React from 'react';
import { Encoding, getEncodingLabel } from '../utils/encodingDetector';

interface Props {
  value: Encoding;
  detected?: Encoding;
  onChange: (encoding: Encoding) => void;
  className?: string;
  disabled?: boolean;
}

const ENCODINGS: Encoding[] = ['UTF-8', 'UTF-16', 'Windows-1258', 'CP932', 'Shift_JIS'];

const EncodingSelector: React.FC<Props> = ({
  value,
  detected,
  onChange,
  className = '',
  disabled = false,
}) => {
  const current: Encoding =
    value && ENCODINGS.includes(value) ? value : detected && ENCODINGS.includes(detected) ? detected : 'UTF-8';

  return (
    <div className={`space-y-1 ${className}`}>
      <select
        value={current}
        disabled={disabled}
        onChange={(e) => {
          const next = e.target.value as Encoding;
          if (ENCODINGS.includes(next)) onChange(next);
        }}
        className="bg-gray-800 border border-gray-600 rounded px-2 py-1.5 text-xs text-white w-full disabled:opacity-50 focus:outline-none focus:border-blue-500"
        title="Character encoding - change to re-decode file"
      >
        {ENCODINGS.map((enc) => (
          <option key={enc} value={enc}>
            {getEncodingLabel(enc)}
            {detected === enc ? ' (Detected)' : ''}
          </option>
        ))}
      </select>
      <p className="text-[10px] text-gray-500 truncate">
        {disabled ? 'Updating......' : `Current: ${getEncodingLabel(current)}${detected === current ? ' (Detected)' : ''}`}
      </p>
    </div>
  );
};

export default EncodingSelector;
