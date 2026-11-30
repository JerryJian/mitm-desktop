import { useEffect, useState, type ReactNode } from 'react'
import { ArrowDown } from 'lucide-react'

const columns = [
  { key: 'number', label: '#', width: 76, min: 76 },
  { key: 'method', label: '方法', width: 76, min: 64 },
  { key: 'name', label: '请求路径 / 域名', width: 310, min: 140 },
  { key: 'status', label: '状态', width: 72, min: 64 },
  { key: 'type', label: '类型', width: 72, min: 64 },
  { key: 'size', label: '大小', width: 90, min: 76 },
  { key: 'time', label: '耗时', width: 94, min: 80 },
]
const storageKey = 'mitm-desktop:request-column-widths'

export default function RequestTable({ children, count, sortByDuration, onSort }: {
  children: ReactNode; count: number; sortByDuration: boolean; onSort: () => void
}) {
  const [widths, setWidths] = useState<number[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || 'null')
      return columns.map((column, i) => Array.isArray(saved) && Number.isFinite(saved[i])
        ? Math.max(column.min, Math.min(3000, saved[i])) : column.width)
    } catch { return columns.map(column => column.width) }
  })
  useEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify(widths)) } catch { /* optional preference */ }
  }, [widths])
  const effective = widths.map((width, i) => i === 0 ? Math.max(width, String(count).length * 10 + 28) : width)
  const resize = (index: number, width: number) => setWidths(current =>
    current.map((value, i) => i === index ? Math.max(columns[i].min, Math.min(3000, width)) : value))
  return <table className="flow-table resizable-table" style={{ width: `max(100%, ${effective.reduce((a, b) => a + b, 0)}px)` }}>
    <colgroup>{columns.map((column, i) => <col key={column.key} style={{ width: effective[i] }} />)}</colgroup>
    <thead><tr>{columns.map((column, i) => <th key={column.key} className={`${column.key}-col`}>
      {column.key === 'time' ? <button title={sortByDuration ? '恢复捕获顺序' : '按耗时从高到低排序'} onClick={onSort}>耗时 <ArrowDown size={11} style={{ color: sortByDuration ? '#217b59' : undefined }} /></button> : column.label}
      <span className="column-resizer" role="separator" aria-label={`调整${column.label}列宽`}
        aria-orientation="vertical" aria-valuenow={Math.round(effective[i])} aria-valuemin={column.min} aria-valuemax={3000}
        tabIndex={0} title="拖动调整列宽，双击恢复默认"
        onDoubleClick={event => { event.stopPropagation(); resize(i, column.width) }}
        onKeyDown={event => {
          if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            event.preventDefault(); resize(i, effective[i] + (event.key === 'ArrowRight' ? 10 : -10))
          } else if (event.key === 'Home') { event.preventDefault(); resize(i, column.width) }
        }}
        onPointerDown={event => {
          if (event.button !== 0) return
          event.preventDefault(); event.stopPropagation()
          const target = event.currentTarget
          const start = event.clientX
          const width = target.parentElement!.getBoundingClientRect().width
          target.setPointerCapture(event.pointerId)
          const move = (next: PointerEvent) => resize(i, width + next.clientX - start)
          const cleanup = () => {
            target.removeEventListener('pointermove', move)
            target.removeEventListener('pointerup', cleanup)
            target.removeEventListener('pointercancel', cleanup)
            target.removeEventListener('lostpointercapture', cleanup)
          }
          target.addEventListener('pointermove', move)
          target.addEventListener('pointerup', cleanup)
          target.addEventListener('pointercancel', cleanup)
          target.addEventListener('lostpointercapture', cleanup)
        }} />
    </th>)}</tr></thead>
    <tbody>{children}</tbody>
  </table>
}
