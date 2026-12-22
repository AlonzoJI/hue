import React from 'react';

/** A large heading: the main point in black, the detail in gray. */
export const Heading: React.FC<{
  main: React.ReactNode;
  detail?: React.ReactNode;
  as?: 'h1' | 'h2' | 'p';
  size?: 'display' | 'headline' | 'title' | 'lead';
  lang?: string;
  id?: string;
  className?: string;
  style?: React.CSSProperties;
}> = ({ main, detail, as: Tag = 'h1', size = 'display', lang, id, className = '', style }) => (
  <Tag id={id} lang={lang} className={`t-${size} ${className}`.trim()} style={style}>
    {main}
    {detail ? <>{' '}<span className="soft">{detail}</span></> : null}
  </Tag>
);

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement>;

/** Black pill for a main action, or a quiet gray one for a second action. */
export const Pill: React.FC<ButtonProps & { variant?: 'main' | 'quiet'; size?: 'lg' | 'md'; wide?: boolean }> = ({
  variant = 'main', size = 'lg', wide, className = '', type = 'button', ...rest
}) => (
  <button
    type={type}
    className={['pill', variant === 'quiet' && 'pill-quiet', size === 'md' && 'pill-md', wide && 'pill-wide', className].filter(Boolean).join(' ')}
    {...rest}
  />
);

/** Underlined text button for small actions. */
export const TextButton: React.FC<ButtonProps> = ({ className = '', type = 'button', ...rest }) => (
  <button type={type} className={`text-btn ${className}`.trim()} {...rest} />
);

/** A row of small text actions. */
export const Actions: React.FC<{ children: React.ReactNode; gap?: number; style?: React.CSSProperties }> = ({ children, gap = 26, style }) => (
  <div style={{ display: 'flex', flexWrap: 'wrap', columnGap: gap, ...style }}>{children}</div>
);

/** Secondary text in gray. */
export const Note: React.FC<{ children: React.ReactNode; large?: boolean; id?: string; style?: React.CSSProperties; role?: string }> = ({
  children, large, id, style, role,
}) => (
  <p id={id} role={role} className={`muted ${large ? 't-large' : 't-body'}`} style={style}>{children}</p>
);

export interface Choice<T extends string> {
  value: T;
  label: React.ReactNode;
  detail?: React.ReactNode;
}

/** A list of large text options. Native radios underneath, so arrow keys and screen readers work. */
export function ChoiceList<T extends string>({ name, legend, options, value, onChange }: {
  name: string;
  legend: string;
  options: Choice<T>[];
  value: T | null;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className="choices">
      <legend className="sr-only">{legend}</legend>
      {options.map(option => (
        <label key={option.value} className="choice">
          <input
            type="radio"
            className="sr-only"
            name={name}
            value={option.value}
            checked={value === option.value}
            onChange={() => onChange(option.value)}
          />
          <span className="choice-text">
            <span className="choice-label">{option.label}</span>
            {option.detail && <span className="choice-detail">{option.detail}</span>}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/** A short row of options as pills. The chosen one is black. */
export function PillChoices<T extends string>({ name, legend, options, value, onChange, showLegend }: {
  name: string;
  legend: string;
  options: Choice<T>[];
  value: T | null;
  onChange: (value: T) => void;
  showLegend?: boolean;
}) {
  return (
    <fieldset style={{ border: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <legend className={showLegend ? 'muted' : 'sr-only'} style={showLegend ? { marginBottom: 12 } : undefined}>{legend}</legend>
      <div className="pill-choices">
        {options.map(option => (
          <label key={option.value} className="pill-choice">
            <input
              type="radio"
              className="sr-only"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** A text field with its label above it. */
export const TextField: React.FC<React.InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: React.ReactNode; hintId?: string; invalid?: boolean }> = ({
  label, hint, hintId, invalid, id, ...rest
}) => {
  const inputId = id ?? `field-${label.toLowerCase().replace(/[^a-z]+/g, '-')}`;
  return (
    <div className="field">
      <label htmlFor={inputId} className="muted">{label}</label>
      <input id={inputId} className="field-input" aria-invalid={invalid || undefined} aria-describedby={hint ? hintId : undefined} {...rest} />
      {hint && <p id={hintId} className="t-body" style={{ color: invalid ? 'var(--error)' : 'var(--muted)' }}>{hint}</p>}
    </div>
  );
};

/** An error message that screen readers announce. */
export const ErrorText: React.FC<{ children: React.ReactNode; style?: React.CSSProperties }> = ({ children, style }) => (
  <p role="alert" className="t-body" style={{ color: 'var(--error)', ...style }}>{children}</p>
);
