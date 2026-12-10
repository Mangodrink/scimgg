import type React from 'react';
import './OsrsToggle.css';

interface OsrsToggleProps {
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
  readonly disabled?: boolean;
  readonly size?: 'default' | 'small';
  readonly accessibleLabel?: string;
  readonly tabIndex?: -1;
}

export const OsrsToggle: React.FC<OsrsToggleProps> = ({
  checked,
  onChange,
  disabled,
  size = 'default',
  accessibleLabel,
  tabIndex,
}) => {
  return (
    <button
      type="button"
      tabIndex={tabIndex}
      role="switch"
      aria-checked={checked}
      aria-label={accessibleLabel}
      disabled={disabled}
      className={`osrs-toggle osrs-toggle--${size}`}
      onClick={() => onChange(!checked)}
    >
      <span className="osrs-toggle__track">
        <span className="osrs-toggle__knob" />
      </span>
    </button>
  );
};
