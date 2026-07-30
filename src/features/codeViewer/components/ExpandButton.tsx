import React from 'react';
import { Plus, Minus } from 'lucide-react';

interface ExpandButtonProps {
  isExpanded: boolean;
  hasChildren: boolean;
  onToggle: (e: React.MouseEvent) => void;
  size?: number;
}

/** +/- control rendered inside SVG foreignObject or as HTML overlay */
export const ExpandButton: React.FC<ExpandButtonProps> = ({
  isExpanded,
  hasChildren,
  onToggle,
  size = 14,
}) => {
  if (!hasChildren) return <span className="inline-block w-4" />;

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onToggle(e);
      }}
      className="inline-flex items-center justify-center w-4 h-4 rounded bg-gray-700/90 hover:bg-gray-600 border border-gray-500 text-white"
      title={isExpanded ? 'Collapse' : 'Expand'}
    >
      {isExpanded ? <Minus size={size - 4} /> : <Plus size={size - 4} />}
    </button>
  );
};

export default ExpandButton;
