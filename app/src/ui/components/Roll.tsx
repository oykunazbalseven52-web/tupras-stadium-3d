/** Karakter değişince aşağıdan kayarak giren sayaç. */
export function Roll({ value, className }: { value: string; className?: string }) {
  return (
    <span className={'roll ' + (className ?? '')} aria-label={value}>
      {[...value].map((ch, i) => (
        <span key={`${i}-${ch}`} className="roll-ch" aria-hidden="true" style={{ animationDelay: `${i * 28}ms` }}>
          {ch}
        </span>
      ))}
    </span>
  )
}
