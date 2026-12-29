'use client'

import { Area, AreaChart, Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { GrowthDay } from '@/lib/command/pushes'
import { DayPoint, fmtInt, fmtMoney, FunnelStep, RevenuePoint, ToolStat } from '@/lib/command/aggregate'
import { TOOLS, TOOL_BY_KEY, ToolKey } from '@/lib/command/types'
import { REVENUE_SOURCES } from '@/lib/command/revenue-sources'
import { Empty } from './ui'

const AXIS = { fill: '#8a8a8a', fontSize: 11 }
const GRID = '#242424'
const SURFACE = '#161616'

function TipBox({ title, rows, total }: { title: string; rows: { name: string; value: string; color?: string }[]; total?: string }) {
  return (
    <div className="rounded-lg border border-[#333] bg-[#1e1e1e] px-3 py-2 text-xs shadow-xl">
      <p className="mb-1.5 font-medium text-[#efefef]">{title}</p>
      <ul className="space-y-1">
        {rows.map((r) => (
          <li key={r.name} className="flex items-center gap-2">
            {r.color ? <span className="h-2 w-2 rounded-full" style={{ background: r.color }} /> : null}
            <span className="text-[#9c9c9c]">{r.name}</span>
            <span className="ml-auto pl-4 font-semibold text-[#efefef] cc-num">{r.value}</span>
          </li>
        ))}
      </ul>
      {total ? (
        <p className="mt-1.5 flex justify-between border-t border-[#333] pt-1.5 text-[#9c9c9c]">
          Total <span className="font-semibold text-[#efefef] cc-num">{total}</span>
        </p>
      ) : null}
    </div>
  )
}

export function ToolLegend({ active }: { active?: Set<ToolKey> }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5">
      {TOOLS.map((t) => (
        <li
          key={t.key}
          className="flex items-center gap-1.5 text-xs text-[#9c9c9c]"
          style={{ opacity: active && !active.has(t.key) ? 0.4 : 1 }}
        >
          <span className="h-2 w-2 rounded-full" style={{ background: t.color }} />
          {t.label}
        </li>
      ))}
    </ul>
  )
}

/** What people did each day, split by tool. One axis, fixed tool colours. */
export function ActivityByTool({ days }: { days: DayPoint[] }) {
  const data = days.map((d) => ({ label: d.label, ...d.byTool, total: d.actions }))
  const used = new Set(TOOLS.filter((t) => days.some((d) => d.byTool[t.key] > 0)).map((t) => t.key))
  if (used.size === 0) {
    return <Empty title="No activity in this range" body="Nobody outside the team did anything tracked. Try a longer range or include team accounts." />
  }
  return (
    <div>
      <div className="h-64 w-full sm:h-72">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 4, right: 4, left: 0, bottom: 0 }} barCategoryGap="22%">
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis dataKey="label" tick={AXIS} axisLine={false} tickLine={false} minTickGap={24} />
            <YAxis allowDecimals={false} width={30} tick={AXIS} axisLine={false} tickLine={false} />
            <Tooltip
              cursor={{ fill: 'rgba(255,255,255,0.04)' }}
              content={({ active, payload, label }) => {
                if (!active || !payload?.length) return null
                const rows = payload
                  .filter((p) => Number(p.value) > 0)
                  .map((p) => ({
                    name: TOOL_BY_KEY[p.dataKey as ToolKey]?.label ?? String(p.dataKey),
                    value: fmtInt(Number(p.value)),
                    color: TOOL_BY_KEY[p.dataKey as ToolKey]?.color,
                  }))
                  .reverse()
                const total = rows.length > 1 ? fmtInt(Number(payload[0]?.payload?.total ?? 0)) : undefined
                return <TipBox title={String(label)} rows={rows.length ? rows : [{ name: 'No activity', value: '0' }]} total={total} />
              }}
            />
            {TOOLS.map((t) => (
              <Bar key={t.key} dataKey={t.key} stackId="a" fill={t.color} stroke={SURFACE} strokeWidth={1} maxBarSize={34} isAnimationActive={false} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-3">
        <ToolLegend active={used} />
      </div>
    </div>
  )
}

/** A single measure over time. The card title names the series, so no legend. */
export function TrendArea({
  days,
  dataKey,
  color,
  name,
  money = false,
  id,
}: {
  days: DayPoint[]
  dataKey: 'active' | 'signups' | 'actions' | 'revenueCents'
  color: string
  name: string
  money?: boolean
  id: string
}) {
  const data = days.map((d) => ({ label: d.label, v: d[dataKey] }))
  const fmt = (v: number) => (money ? fmtMoney(v) : fmtInt(v))
  return (
    <div className="h-48 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 6, right: 4, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id={`g-${id}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.28} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis dataKey="label" tick={AXIS} axisLine={false} tickLine={false} minTickGap={28} />
          <YAxis
            allowDecimals={false}
            width={money ? 46 : 30}
            tick={AXIS}
            axisLine={false}
            tickLine={false}
            tickFormatter={(v: number) => (money ? `$${Math.round(v / 100)}` : String(v))}
          />
          <Tooltip
            cursor={{ stroke: '#555', strokeDasharray: '3 3' }}
            content={({ active, payload, label }) =>
              active && payload?.length ? (
                <TipBox title={String(label)} rows={[{ name, value: fmt(Number(payload[0].value)), color }]} />
              ) : null
            }
          />
          <Area type="monotone" dataKey="v" stroke={color} strokeWidth={2} fill={`url(#g-${id})`} isAnimationActive={false} activeDot={{ r: 4, stroke: SURFACE, strokeWidth: 2 }} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}

export function DayBars({
  days,
  dataKey,
  color,
  name,
  money = false,
}: {
  days: DayPoint[]
  dataKey: 'signups' | 'revenueCents'
  color: string
  name: string
  money?: boolean
}) {
  const data = days.map((d) => ({ label: d.label, v: d[dataKey] }))
  return (
    <div className="h-48 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 6, right: 4, left: 0, bottom: 0 }} barCategoryGap="22%">
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis dataKey="label" tick={AXIS} axisLine={false} tickLine={false} minTickGap={28} />
          <YAxis
            allowDecimals={false}
            width={money ? 46 : 30}
            tick={AXIS}
            axisLine={false}
            tickLine={false}
            tickFormatter={(v: number) => (money ? `$${Math.round(v / 100)}` : String(v))}
          />
          <Tooltip
            cursor={{ fill: 'rgba(255,255,255,0.04)' }}
            content={({ active, payload, label }) =>
              active && payload?.length ? (
                <TipBox
                  title={String(label)}
                  rows={[{ name, value: money ? fmtMoney(Number(payload[0].value)) : fmtInt(Number(payload[0].value)), color }]}
                />
              ) : null
            }
          />
          <Bar dataKey="v" fill={color} radius={[4, 4, 0, 0]} maxBarSize={34} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

export const ARRIVALS = [
  { key: 'organic', label: 'Organic', color: '#00a888' },
  { key: 'linked', label: 'Your links', color: '#e76624' },
  { key: 'unknown', label: 'Source not saved', color: '#5c5c5c' },
] as const

/** New people per day by how they arrived, with a dashed line on each day we did something. */
export function GrowthBars({ days }: { days: GrowthDay[] }) {
  const shown = ARRIVALS.filter((a) => days.some((d) => d[a.key] > 0))
  if (!shown.length) return <Empty title="Nobody new on these days" />
  return (
    <div>
      <div className="h-56 w-full sm:h-64">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={days} margin={{ top: 14, right: 4, left: 0, bottom: 0 }} barCategoryGap="22%">
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis dataKey="label" tick={AXIS} axisLine={false} tickLine={false} minTickGap={24} />
            <YAxis allowDecimals={false} width={30} tick={AXIS} axisLine={false} tickLine={false} />
            <Tooltip
              cursor={{ fill: 'rgba(255,255,255,0.04)' }}
              content={({ active, payload, label }) => {
                const d = payload?.[0]?.payload as GrowthDay | undefined
                if (!active || !d) return null
                const rows: { name: string; value: string; color?: string }[] = shown.map((a) => ({ name: a.label, value: fmtInt(d[a.key]), color: a.color }))
                return <TipBox title={String(label)} rows={[...rows, ...d.pushes.slice(0, 4).map((p) => ({ name: `You did: ${p}`, value: '' }))]} total={fmtInt(d.total)} />
              }}
            />
            {days.filter((d) => d.pushes.length).map((d) => <ReferenceLine key={d.day} x={d.label} stroke="#f3c969" strokeDasharray="3 3" />)}
            {shown.map((a) => <Bar key={a.key} dataKey={a.key} stackId="a" fill={a.color} stroke={SURFACE} strokeWidth={1} maxBarSize={34} isAnimationActive={false} />)}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-[#9c9c9c]">
        {shown.map((a) => <li key={a.key} className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: a.color }} />{a.label}</li>)}
        {days.some((d) => d.pushes.length) ? <li className="flex items-center gap-1.5"><span className="h-3 border-l border-dashed border-[#f3c969]" />You did something</li> : null}
      </ul>
    </div>
  )
}

/** Ranked horizontal bars — one row per tool, labelled directly. */
export function ToolRanking({ tools, onPick }: { tools: ToolStat[]; onPick?: (k: ToolKey) => void }) {
  const ranked = [...tools].sort((a, b) => b.actions - a.actions)
  const max = Math.max(1, ...ranked.map((t) => t.actions))
  return (
    <ul className="space-y-2.5">
      {ranked.map((t) => (
        <li key={t.key}>
          <button
            type="button"
            onClick={() => onPick?.(t.key)}
            className="group block w-full text-left"
            title={`${t.label}: ${fmtInt(t.actions)} actions by ${fmtInt(t.users)} people`}
          >
            <div className="mb-1 flex items-baseline justify-between gap-3 text-xs">
              <span className="font-medium text-[var(--cc-text)] group-hover:underline">{t.label}</span>
              <span className="text-[var(--cc-muted)] cc-num">
                <span className="font-semibold text-[var(--cc-text)]">{fmtInt(t.actions)}</span> · {fmtInt(t.users)}{' '}
                {t.users === 1 ? 'person' : 'people'}
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-[var(--cc-raised)]">
              <div
                className="h-2 rounded-full"
                style={{ width: `${t.actions ? Math.max(1.5, (t.actions / max) * 100) : 0}%`, background: t.color }}
              />
            </div>
          </button>
        </li>
      ))}
    </ul>
  )
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const hourLabel = (h: number) => (h === 0 ? '12a' : h === 12 ? '12p' : h < 12 ? `${h}a` : `${h - 12}p`)

/** When people are on. One hue, light = busy, fading to the surface at zero. */
export function Heatmap({ heat, max }: { heat: number[][]; max: number }) {
  if (max === 0) return <Empty title="Nothing to show yet" />
  return (
    <div className="overflow-x-auto">
      <div className="min-w-[420px]">
        <div className="grid gap-[3px]" style={{ gridTemplateColumns: '32px repeat(24, minmax(0, 1fr))' }}>
          <span />
          {Array.from({ length: 24 }, (_, h) => (
            <span key={h} className="text-center text-[10px] text-[var(--cc-faint)]">
              {h % 3 === 0 ? hourLabel(h) : ''}
            </span>
          ))}
          {heat.map((row, d) => (
            <div key={d} className="contents">
              <span className="self-center text-[11px] text-[var(--cc-muted)]">{WEEKDAYS[d]}</span>
              {row.map((v, h) => (
                <span
                  key={h}
                  title={`${WEEKDAYS[d]} ${hourLabel(h)} — ${fmtInt(v)} ${v === 1 ? 'action' : 'actions'}`}
                  className="aspect-square rounded-[3px]"
                  style={{
                    background: v === 0 ? '#1e1e1e' : `rgba(81, 156, 237, ${0.22 + 0.78 * (v / max)})`,
                  }}
                />
              ))}
            </div>
          ))}
        </div>
        <div className="mt-3 flex items-center justify-end gap-2 text-[10px] text-[var(--cc-faint)]">
          Quiet
          <span className="flex gap-[3px]">
            {[0, 0.25, 0.5, 0.75, 1].map((s) => (
              <span
                key={s}
                className="h-2.5 w-2.5 rounded-[3px]"
                style={{ background: s === 0 ? '#1e1e1e' : `rgba(81, 156, 237, ${0.22 + 0.78 * s})` }}
              />
            ))}
          </span>
          Busy · peak {fmtInt(max)}/hr
        </div>
      </div>
    </div>
  )
}

/** Ordered steps, so one hue stepping darker — not four identity colours. */
const FUNNEL_STEPS = ['#84b9f3', '#519ced', '#2370cd', '#1757ac']

export function FunnelBars({ steps }: { steps: FunnelStep[] }) {
  const top = Math.max(1, steps[0]?.count ?? 1)
  return (
    <ol className="space-y-3">
      {steps.map((s, i) => {
        const prev = i > 0 ? steps[i - 1].count : null
        const rate = prev ? Math.round((s.count / prev) * 100) : null
        return (
          <li key={s.label}>
            <div className="mb-1 flex items-baseline justify-between gap-3">
              <span className="text-xs font-medium text-[var(--cc-text)]">{s.label}</span>
              <span className="text-xs text-[var(--cc-muted)] cc-num">
                <span className="text-sm font-semibold text-[var(--cc-text)]">{fmtInt(s.count)}</span>
                {rate !== null ? ` · ${rate}% of previous` : ''}
              </span>
            </div>
            <div className="h-6 w-full rounded-md bg-[var(--cc-raised)]">
              <div
                className="h-6 rounded-md"
                style={{ width: `${s.count ? Math.max(1.5, (s.count / top) * 100) : 0}%`, background: FUNNEL_STEPS[i] ?? FUNNEL_STEPS[3] }}
                title={`${s.label}: ${fmtInt(s.count)} — ${s.hint}`}
              />
            </div>
          </li>
        )
      })}
    </ol>
  )
}

/** Revenue per period, stacked by where it came from. Fixed colour per source. */
export function RevenueBars({ points }: { points: RevenuePoint[] }) {
  const used = REVENUE_SOURCES.filter((src) => points.some((p) => p.bySource[src.key] > 0))
  const data = points.map((p) => ({ label: p.label, full: p.full, total: p.cents, count: p.count, ...p.bySource }))
  return (
    <div>
      <div className="h-64 w-full sm:h-72">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 6, right: 4, left: 0, bottom: 0 }} barCategoryGap="22%">
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis dataKey="label" tick={AXIS} axisLine={false} tickLine={false} minTickGap={20} />
            <YAxis
              width={54}
              tick={AXIS}
              axisLine={false}
              tickLine={false}
              tickFormatter={(v: number) => (v >= 100000 ? `$${Math.round(v / 100000)}k` : `$${Math.round(v / 100)}`)}
            />
            <Tooltip
              cursor={{ fill: 'rgba(255,255,255,0.04)' }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null
                const row = payload[0].payload as { full: string; total: number; count: number } & Record<string, number>
                const rows = REVENUE_SOURCES.filter((src) => row[src.key] > 0).map((src) => ({
                  name: src.label,
                  value: fmtMoney(row[src.key]),
                  color: src.color,
                }))
                return (
                  <TipBox
                    title={`${row.full} · ${fmtInt(row.count)} ${row.count === 1 ? 'payment' : 'payments'}`}
                    rows={rows.length ? rows : [{ name: 'No payments', value: '$0' }]}
                    total={rows.length > 1 ? fmtMoney(row.total) : undefined}
                  />
                )
              }}
            />
            {REVENUE_SOURCES.map((src) => (
              <Bar key={src.key} dataKey={src.key} stackId="r" fill={src.color} stroke={SURFACE} strokeWidth={1} maxBarSize={42} isAnimationActive={false} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      {used.length > 1 ? (
        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5">
          {used.map((src) => (
            <li key={src.key} className="flex items-center gap-1.5 text-xs text-[#9c9c9c]">
              <span className="h-2 w-2 rounded-full" style={{ background: src.color }} />
              {src.label}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
