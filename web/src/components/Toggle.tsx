interface Props<T extends string> {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: string; hint: string }[];
}

/** Botones excluyentes chicos, con la explicación de cada opción al pasar el mouse. */
export function Toggle<T extends string>({ label, value, onChange, options }: Props<T>) {
  return (
    <div className="flex items-center gap-1.5" role="radiogroup" aria-label={label}>
      <span>{label}:</span>
      <div className="flex rounded-md bg-stone-100 p-0.5 dark:bg-stone-800">
        {options.map((o) => (
          <button
            key={o.value}
            role="radio"
            aria-checked={o.value === value}
            title={o.hint}
            onClick={() => onChange(o.value)}
            className={`rounded px-2 py-0.5 transition-colors ${
              o.value === value
                ? "bg-white font-medium text-stone-900 shadow-sm dark:bg-stone-700 dark:text-stone-100"
                : "hover:text-stone-800 dark:hover:text-stone-200"
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}
