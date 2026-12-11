import type { SupabaseClient } from "@supabase/supabase-js"
import { getScheduleErpSession } from "@/lib/schedule/erp-session"
import { unstable_noStore as noStore } from "next/cache"
import type {
  MachineRow,
  ScheduleBlockRow,
  ShiftCategory,
  WeeklyCalendarCell,
  WeeklyCalendarData,
} from "@/types/schedule"
import { buildWeekDays, getWeekRange } from "./date"
import { sortUnassignedManualFirst } from "./sort-unassigned"

function makeCellKey(machineId: string, shiftCategory: string, date: string) {
  return `${machineId}__${shiftCategory}__${date}`
}

function normalizeShift(shift: ShiftCategory): "day" | "night" {
  return shift === "night" ? "night" : "day"
}

function toYmd(value: string) {
  return value.slice(0, 10)
}

function getShiftLabel(shift: "day" | "night"): "日勤" | "夜勤" {
  return shift === "night" ? "夜勤" : "日勤"
}

export async function getWeeklyCalendarData(baseDate?: string, verifiedClient?: SupabaseClient): Promise<WeeklyCalendarData> {
  noStore()
  const client = verifiedClient ?? (await getScheduleErpSession())?.client
  if (!client) throw new Error("ERP認証が必要です")
  const supabase: SupabaseClient = client
  const { start, startYmd, endYmd } = getWeekRange(baseDate)
  const weekDays = buildWeekDays(start)

  const [
  { data: weekRows, error: weekError },
  { data: unassignedRows, error: unassignedError },
  { data: machines, error: machinesError },
] = await Promise.all([
  supabase
    .from("vw_schedule_blocks_with_details")
    .select("*")
    .gte("scheduled_date", startYmd)
    .lte("scheduled_date", endYmd)
    .order("scheduled_date", { ascending: true })
    .order("display_order", { ascending: true })
    .order("shift_sort_order", { ascending: true })
    .order("sequence_no", { ascending: true, nullsFirst: false }),

  supabase
  .from("vw_schedule_blocks_with_details")
  .select("*")
  .eq("block_status", "unassigned")
  .order("order_number", { ascending: true })
  .order("unit_name", { ascending: true }),

  supabase
  .from("machines")
  .select("id, machine_name, display_order, is_active, day_shift_enabled, night_shift_enabled")
  .eq("is_active", true)
  .order("display_order", { ascending: true }),
])

  if (weekError) {
    throw new Error(`週間予定の取得に失敗しました: ${weekError.message}`)
  }
  if (unassignedError) {
    throw new Error(`未割当案件の取得に失敗しました: ${unassignedError.message}`)
  }
  if (machinesError) {
    throw new Error(`印刷機マスタの取得に失敗しました: ${machinesError.message}`)
  }


  // 備考は案件が0件のセルにも存在するため、独立したテーブルから取得
  const { data: memoRows, error: memoError } = await supabase
        .from("schedule_cell_memos")
        .select("machine_id, scheduled_date, shift_category, memo")
        .gte("scheduled_date", startYmd)
        .lte("scheduled_date", endYmd)

  if (memoError) {
    // SQL未適用の環境では予定表自体は表示できるようにする
    console.error("セル備考の取得に失敗しました:", memoError.message)
  }

  // Schema probe and paginated manual fetch. Null order numbers sort last in the existing
  // unassigned query (which may already hit PostgREST's row cap), so load manual jobs separately.
  async function getManualRows(unassigned: boolean): Promise<{ ready: boolean; rows: ScheduleBlockRow[] }> {
    const rows: ScheduleBlockRow[] = []
    const pageSize = 500
    for (let from=0;;from+=pageSize) {
      let query = supabase.from("vw_schedule_blocks_with_details").select("*").not("manual_kind","is",null)
      query = unassigned ? query.eq("block_status","unassigned") : query.gte("scheduled_date",startYmd).lte("scheduled_date",endYmd)
      const { data, error } = await query.order("block_id",{ascending:true}).range(from,from+pageSize-1)
      if (error) {
        if (from===0 && ["42703","PGRST204"].includes(error.code ?? "")) return {ready:false,rows:[]}
        throw new Error("手動案件の取得に失敗しました")
      }
      const page = (data ?? []) as ScheduleBlockRow[]
      rows.push(...page)
      if (page.length<pageSize) break
    }
    return {ready:true,rows}
  }
  const manualUnassigned = await getManualRows(true)
  const manualWeek = manualUnassigned.ready ? await getManualRows(false) : {ready:false,rows:[]}
  const manualJobsAvailable = manualUnassigned.ready && manualWeek.ready
  const mergeByBlock = (first: ScheduleBlockRow[], rest: ScheduleBlockRow[]) =>
    [...new Map([...first,...rest].map(row=>[row.block_id,row])).values()]

  let typedWeekRows = mergeByBlock((weekRows ?? []) as ScheduleBlockRow[], manualWeek.rows)

  // MQは schedule_blocks ではなく親印刷指示単位。
  // 別ビューで「基幹の1台目」を判定し、割当行にのみMQを表示する。
  // SQL導入前でも既存スケジュールの表示を妨げない。
  const unitIds = [...new Set(typedWeekRows.map((row) => row.print_unit_id).filter(Boolean))]
  const mqByUnit = new Map<string, {
    mq_key: string
    mq_is_first: boolean
    mq_amount: number | null
    mq_origin: "source" | "manual" | "missing" | "not_first"
  }>()
  let mqReady = true
  for (let offset = 0; offset < unitIds.length; offset += 100) {
    const { data: mqRows, error: mqError } = await supabase
      .from("vw_schedule_unit_mq")
      .select("print_unit_id, mq_key, mq_is_first, mq_amount, mq_origin")
      .in("print_unit_id", unitIds.slice(offset, offset + 100))
    if (mqError) {
      console.error("MQの取得に失敗しました（MQ未導入の場合はSQL適用が必要）:", mqError.message)
      mqReady = false
      break
    }
    for (const row of mqRows ?? []) {
      mqByUnit.set(row.print_unit_id, {
        mq_key: row.mq_key,
        mq_is_first: row.mq_is_first,
        mq_amount: row.mq_amount === null ? null : Number(row.mq_amount),
        mq_origin: row.mq_origin,
      })
    }
  }
  if (mqReady) {
    typedWeekRows = typedWeekRows.map((row) => ({
      ...row,
      ...mqByUnit.get(row.print_unit_id),
    }))
  }
  const typedUnassignedRows = sortUnassignedManualFirst(mergeByBlock(manualUnassigned.rows, (unassignedRows ?? []) as ScheduleBlockRow[]))

  const machineRows: MachineRow[] = (machines ?? []).flatMap((m) => {
  const rows: MachineRow[] = []

  if (m.day_shift_enabled) {
    rows.push({
      machine_id: m.id,
      machine_name: m.machine_name,
      display_order: m.display_order ?? 0,
      shift_category: "day",
      shift_label: "日勤",
      machine_shift_name: `${m.machine_name} 日勤`,
    })
  }

  if (m.night_shift_enabled) {
    rows.push({
      machine_id: m.id,
      machine_name: m.machine_name,
      display_order: m.display_order ?? 0,
      shift_category: "night",
      shift_label: "夜勤",
      machine_shift_name: `${m.machine_name} 夜勤`,
    })
  }

  return rows
})

  const cells: Record<string, WeeklyCalendarCell> = {}

  for (const machineRow of machineRows) {
    for (const day of weekDays) {
      const key = makeCellKey(machineRow.machine_id, machineRow.shift_category, day.date)
      cells[key] = {
        machine_id: machineRow.machine_id,
        shift_category: machineRow.shift_category,
        date: day.date,
        blocks: [],
      }
    }
  }

  for (const row of typedWeekRows) {
    if (!row.machine_id || !row.scheduled_date) continue

    const shift = normalizeShift(row.shift_category)
    const scheduledDate = toYmd(row.scheduled_date)
    const key = makeCellKey(row.machine_id, shift, scheduledDate)

    if (!cells[key]) {
      cells[key] = {
        machine_id: row.machine_id,
        shift_category: shift,
        date: scheduledDate,
        blocks: [],
      }
    }

    cells[key].blocks.push(row)
  }

  for (const row of memoRows ?? []) {
    const key = makeCellKey(row.machine_id, row.shift_category, row.scheduled_date)
    if (cells[key]) {
      cells[key].memo = row.memo ?? ""
    }
  }

  for (const key of Object.keys(cells)) {
    cells[key].blocks.sort((a, b) => {
      const seqA = a.sequence_no ?? 9999
      const seqB = b.sequence_no ?? 9999
      if (seqA !== seqB) return seqA - seqB
      return (a.unit_name ?? "").localeCompare(b.unit_name ?? "", "ja")
    })
  }


  return {
    weekDays,
    machineRows,
    cells,
    unassignedBlocks: typedUnassignedRows,
    manualJobsAvailable,
  }
}