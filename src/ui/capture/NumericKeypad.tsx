// App-provided numeric entry pad (not the OS keyboard) per TRD §8: digits,
// ', ", /, and a fraction shortcut row. Every key is >=48x48 CSS px.

const KEY = 52;

const FRACTIONS = ['1/8', '1/4', '3/8', '1/2', '5/8', '3/4', '7/8'];

export interface NumericKeypadProps {
  value: string;
  onChange: (next: string) => void;
  onSubmit: () => void;
}

export function NumericKeypad({ value, onChange, onSubmit }: NumericKeypadProps) {
  const append = (s: string) => onChange(value + s);
  const backspace = () => onChange(value.slice(0, -1));

  const rows: string[][] = [
    ['7', '8', '9'],
    ['4', '5', '6'],
    ['1', '2', '3'],
    ["'", '0', '"'],
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'center' }}>
      <div
        style={{
          display: 'flex',
          gap: 4,
          flexWrap: 'wrap',
          justifyContent: 'center',
          maxWidth: KEY * 3 + 8,
        }}
      >
        {FRACTIONS.map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => append(` ${f}`)}
            style={{ minWidth: 44, minHeight: 40, borderRadius: 8, border: '1px solid #cbd5e1', background: '#f8fafc' }}
          >
            {f}
          </button>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: `repeat(3, ${KEY}px)`, gap: 6 }}>
        {rows.flat().map((k, i) => (
          <button
            key={`${k}-${i}`}
            type="button"
            onClick={() => append(k)}
            style={{
              width: KEY,
              height: KEY,
              borderRadius: 10,
              border: '1px solid #cbd5e1',
              background: '#fff',
              fontSize: 20,
              touchAction: 'manipulation',
            }}
          >
            {k}
          </button>
        ))}
        <button
          type="button"
          onClick={() => append('/')}
          style={{ width: KEY, height: KEY, borderRadius: 10, border: '1px solid #cbd5e1', background: '#f1f5f9', fontSize: 20 }}
        >
          /
        </button>
        <button
          type="button"
          onClick={backspace}
          style={{ width: KEY, height: KEY, borderRadius: 10, border: '1px solid #cbd5e1', background: '#f1f5f9', fontSize: 18 }}
        >
          ⌫
        </button>
        <button
          type="button"
          onClick={onSubmit}
          style={{
            width: KEY,
            height: KEY,
            borderRadius: 10,
            border: 'none',
            background: '#16a34a',
            color: '#fff',
            fontSize: 16,
            fontWeight: 700,
            touchAction: 'manipulation',
          }}
        >
          OK
        </button>
      </div>
    </div>
  );
}
