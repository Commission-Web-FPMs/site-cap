import { useState } from "react";

type Props = {
  title: string;
  amount: number;
  onChange: (quantity: number) => void;
  disabled?: boolean;
};

export default function Quantity({ title, amount, onChange, disabled }: Props) {
  const [editing, setEditing] = useState<string>();
  return (
    <div className="cap-stepper">
      <button type="button" disabled={disabled || amount <= 1} aria-label={`Retirer une unité de ${title}`}
        onClick={() => onChange(amount - 1)}>−</button>
      <input type="text" inputMode="numeric" pattern="[0-9]+" disabled={disabled}
        aria-label={`Quantité pour ${title}`} value={editing ?? amount}
        onBlur={() => setEditing(undefined)}
        onChange={event => {
          const value = event.currentTarget.value;
          if (!/^\d{0,6}$/.test(value)) return;
          setEditing(value);
          if (Number(value) > 0) onChange(Number(value));
        }} />
      <button type="button" disabled={disabled || amount >= 999999} aria-label={`Ajouter une unité de ${title}`}
        onClick={() => onChange(amount + 1)}>+</button>
    </div>
  );
}
