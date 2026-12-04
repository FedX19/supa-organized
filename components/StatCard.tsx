'use client'

interface StatCardProps {
  label: string
  value: number | string
  icon?: React.ReactNode
}

export function StatCard({ label, value, icon }: StatCardProps) {
  return (
    <div className="bg-card border border-card-border rounded-[14px] p-4">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-slate-400 text-xs font-medium mb-1.5">
            {label}
          </p>
          <p className="text-[28px] font-semibold leading-none tracking-tight text-white tabular-nums">
            {typeof value === 'number' ? value.toLocaleString() : value}
          </p>
        </div>
        {icon && (
          <div className="text-slate-500">
            {icon}
          </div>
        )}
      </div>
    </div>
  )
}
