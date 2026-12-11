"use client"

import * as React from "react"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import ManualPrintJobDialog, { type ManualJobEditor } from "./ManualPrintJobDialog"
import { sortUnassignedManualFirst } from "@/lib/schedule/sort-unassigned"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Search, RefreshCw, ChevronLeft, ChevronRight } from "lucide-react"
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  type DragEndEvent,
  type DragStartEvent,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core"

export type ShiftCategory = "day" | "night" | null

export type ScheduleBlockRow = {
  block_id: string
  print_unit_id: string
  block_no: number
  scheduled_date: string | null
  machine_id: string | null
  shift_category: ShiftCategory
  shift_label: string
  shift_sort_order: number
  sequence_no: number | null
  planned_print_count: number | null
  block_note: string | null
  mq_key?: string | null
  mq_is_first?: boolean
  mq_amount?: number | null
  mq_origin?: "source" | "manual" | "missing" | "not_first"
  actual_start_at: string | null
  actual_end_at: string | null
  actual_work_minutes: number | null
  block_status:
    | "unassigned"
    | "tentative"
    | "assigned"
    | "confirmed"
    | "completed"
  machine_name: string | null
  manufacturer: string | null
  machine_type: string | null
  sheet_group: string | null
  perfecting_type: string | null
  display_order: number | null
  machine_is_active: boolean | null
  machine_shift_name: string
  print_unit_id_ref: string
  print_item_id: string
  unit_no: number
  unit_name: string
  assigned_machine_id: string | null
  unit_status: "unassigned" | "assigned" | "confirmed" | "completed"
  print_item_id_ref: string
  order_entry_id: string | null
  source_file_id: string | null
  part_name: string
  default_machine_id: string | null
  plate_size: string | null
  color_front: number | null
  color_back: number | null
  color_note: string | null
  has_special_color: boolean | null
  print_count: number | null
  press_count: number
  imposition: string | null
  page_count: number | null
  fold_count: number | null
  print_item_note: string | null
  // Populated only after the manual job database migration.
  manual_kind?: string | null
  manual_side?: "front" | "back" | null
  manual_requester?: string | null
  manual_estimated_minutes?: number | null
  manual_mq_enabled?: boolean
  manual_linked_order_number?: string | null
  manual_cancelled_at?: string | null
  print_item_created_at?: string
  print_item_updated_at?: string
  legacy_delivery_date?: string | null
  dtp_completed: boolean | null
  paper_stacked: boolean | null
  plate_completed: boolean | null
  pp_processed: boolean | null
  printing_completed: boolean | null
  order_number: string | null
  customer_code: string | null
  customer_name: string | null
  product_name: string | null
  sales_user_code: string | null
  order_date: string | null
  source_file_name: string | null
  source_file_url: string | null
  source_file_type: string | null
  source_file_is_instruction: boolean | null
  source_file_parsed_status: string | null
  source_file_version_no: number | null
  source_file_is_latest: boolean | null
}

export type MachineRow = {
  machine_id: string
  machine_name: string
  display_order: number
  shift_category: "day" | "night"
  shift_label: "日勤" | "夜勤"
  machine_shift_name: string
}

export type WeekDay = {
  date: string
  label: string
  weekday: string
}

export type WeeklyCalendarCell = {
  machine_id: string
  shift_category: "day" | "night"
  date: string
  blocks: ScheduleBlockRow[]
  memo?: string
}

export type WeeklyCalendarData = {
  weekDays: WeekDay[]
  machineRows: MachineRow[]
  cells: Record<string, WeeklyCalendarCell>
  unassignedBlocks: ScheduleBlockRow[]
  manualJobsAvailable?: boolean
}

type WeeklyScheduleBoardProps = {
  initialData?: WeeklyCalendarData
  initialBaseDate?: string
}

type PrintItemProgressField =
  | "dtp_completed"
  | "paper_stacked"
  | "plate_completed"
  | "pp_processed"
  | "has_special_color"

type UnitProgressField = "printing_completed"

type ProgressField = PrintItemProgressField | UnitProgressField

type DragBlockSource = "unassigned" | "assigned"

type DragBlockData = {
  type: "schedule-block"
  source: DragBlockSource
  block: ScheduleBlockRow
}

type ScheduleCellDropData = {
  type: "schedule-cell"
  machineId: string
  date: string
  shiftCategory: "day" | "night"
}

type UnassignedDropData = {
  type: "unassigned-area"
}

const ERP_ORIGIN = process.env.NEXT_PUBLIC_ERP_ORIGIN || "https://erp.b-p.co.jp"

// Vercel Previewは新しいコミットごとにURLが変わる。
// ERP本番・Previewブランチの固定エイリアス・同一プロジェクトのPreviewデプロイのみ許可する。
function isAllowedErpOrigin(origin: string) {
  if (origin === "https://erp.b-p.co.jp" || origin === ERP_ORIGIN) return true
  try {
    const url = new URL(origin)
    return url.protocol === "https:" &&
      /^mqdriven-[a-z0-9]+-bp-5f70f10d\.vercel\.app$/.test(url.hostname)
  } catch {
    return false
  }
}

const SCHEDULE_CELL_GRID =
  "grid-cols-[44px_72px_240px_34px_34px_34px_34px_120px_58px_52px_90px_34px_72px_98px_90px_90px_34px]"

const SCHEDULE_CELL_GRID_FOCUSED =
  "grid-cols-[52px_90px_360px_42px_42px_42px_42px_170px_80px_70px_130px_44px_96px_120px_130px_110px_44px]"

const SCHEDULE_TABLE_MIN_WIDTH = "min-w-[9100px]"
const SCHEDULE_TABLE_MIN_WIDTH_FOCUSED = "min-w-[12100px]"

const MACHINE_COLUMN_WIDTH = "min-w-[104px]"
const MACHINE_COLUMN_WIDTH_FOCUSED = "min-w-[120px]"

const DAY_COLUMN_WIDTH_PX = 1280
const DAY_COLUMN_WIDTH_PX_FOCUSED = 1700

const SCHEDULE_CELL_MIN_HEIGHT = 104
const SCHEDULE_CELL_MIN_HEIGHT_FOCUSED = 180

function formatDateJP(dateStr: string) {
  const d = new Date(dateStr)
  return `${d.getMonth() + 1}/${d.getDate()}`
}

function getWeekdayJP(dateStr: string) {
  const weekdays = ["日", "月", "火", "水", "木", "金", "土"]
  return weekdays[new Date(dateStr).getDay()]
}

function startOfWeek(date: Date) {
  const d = new Date(date)
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() - d.getDay())
  return d
}

function formatYmd(date: Date) {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, "0")
  const d = String(date.getDate()).padStart(2, "0")
  return `${y}-${m}-${d}`
}

function buildWeekDaysFromBase(baseDate?: string): WeekDay[] {
  const base = baseDate ? new Date(baseDate) : new Date()
  const start = startOfWeek(base)

  return Array.from({ length: 7 }).map((_, i) => {
    const d = new Date(start)
    d.setDate(start.getDate() + i)
    const date = formatYmd(d)

    return {
      date,
      label: formatDateJP(date),
      weekday: getWeekdayJP(date),
    }
  })
}

// セル内は受注番号 → 部品名 → 同一部品内の手動順に並べる
const scheduleOrderCollator = new Intl.Collator("ja", { numeric: true, sensitivity: "base" })

function getScheduleGroup(block: ScheduleBlockRow) {
  return {
    order: (block.order_number ?? "").trim(),
    part: (block.part_name ?? block.unit_name ?? "").trim(),
  }
}

function isSameScheduleGroup(a: ScheduleBlockRow, b?: ScheduleBlockRow) {
  if (!b) return false
  const ga = getScheduleGroup(a)
  const gb = getScheduleGroup(b)
  return ga.order === gb.order && ga.part === gb.part
}

function compareScheduleBlocks(a: ScheduleBlockRow, b: ScheduleBlockRow) {
  const ga = getScheduleGroup(a)
  const gb = getScheduleGroup(b)
  if (!ga.order && gb.order) return 1
  if (ga.order && !gb.order) return -1
  const orderResult = scheduleOrderCollator.compare(ga.order, gb.order)
  if (orderResult !== 0) return orderResult

  if (!ga.part && gb.part) return 1
  if (ga.part && !gb.part) return -1
  const partResult = scheduleOrderCollator.compare(ga.part, gb.part)
  if (partResult !== 0) return partResult

  const seqA = a.sequence_no ?? Number.MAX_SAFE_INTEGER
  const seqB = b.sequence_no ?? Number.MAX_SAFE_INTEGER
  if (seqA !== seqB) return seqA - seqB
  const unitResult = scheduleOrderCollator.compare(a.unit_name ?? "", b.unit_name ?? "")
  if (unitResult !== 0) return unitResult
  return a.block_id.localeCompare(b.block_id)
}

function makeCellKey(machineId: string, shiftCategory: string, date: string) {
  return `${machineId}__${shiftCategory}__${date}`
}

function compactNumber(value: number | null) {
  if (value == null) return "-"
  return value.toLocaleString("ja-JP")
}

function formatMonthDay(value?: string | null) {
  if (!value) return "-"

  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return "-"

  return `${date.getMonth() + 1}/${date.getDate()}`
}

function formatDateTimeJP(value?: string | null) {
  if (!value) return "-"
  const d = new Date(value)

  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(
    d.getMinutes(),
  ).padStart(2, "0")}`
}

function formatWorkMinutes(value?: number | null) {
  if (value == null) return "-"

  const hours = Math.floor(value / 60)
  const minutes = value % 60

  if (hours <= 0) return `${minutes}分`
  if (minutes === 0) return `${hours}時間`

  return `${hours}時間${minutes}分`
}

function formatColorCount(item: ScheduleBlockRow) {
  const front = item.color_front != null ? item.color_front : "-"
  const back = item.color_back != null ? item.color_back : "-"
  return `${front}/${back}`
}

function formatSpecialColor(item: ScheduleBlockRow) {
  if (item.color_note && item.color_note.trim() !== "") return item.color_note
  return "-"
}

function getStatusLabel(status: ScheduleBlockRow["block_status"]) {
  switch (status) {
    case "unassigned":
      return "未割当"
    case "tentative":
      return "仮"
    case "assigned":
      return "割当済"
    case "confirmed":
      return "確定"
    case "completed":
      return "完了"
  }
}

function buildEmptyData(baseDate?: string): WeeklyCalendarData {
  const weekDays = buildWeekDaysFromBase(baseDate)

  return {
    weekDays,
    machineRows: [],
    cells: {},
    unassignedBlocks: [],
  }
}

async function fetchWeeklyCalendarData(baseDate?: string): Promise<WeeklyCalendarData> {
  const qs = new URLSearchParams()
  if (baseDate) qs.set("date", baseDate)

  const res = await fetch(`/api/schedule/weekly?${qs.toString()}`, {
    method: "GET",
    cache: "no-store",
  })

  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new Error(body.error ?? "週間予定データの取得に失敗しました")
  }

  return res.json()
}

type CrossScheduleSearchScope = "all" | "unassigned" | "assigned"

type CrossScheduleSearchResult = {
  block_id: string
  manual_kind?: string | null
  manual_linked_order_number?: string | null
  manual_side?: "front" | "back" | null
  order_number: string | null
  product_name: string | null
  customer_name: string | null
  part_name: string | null
  unit_name: string | null
  plate_size: string | null
  scheduled_date: string | null
  machine_id: string | null
  machine_name: string | null
  shift_category: "day" | "night" | null
  block_status: string
}

export default function WeeklyScheduleBoard({
  initialData,
  initialBaseDate,
}: WeeklyScheduleBoardProps) {
  const [baseDate, setBaseDate] = React.useState<string>(
    initialBaseDate ?? formatYmd(new Date()),
  )
  const [data, setData] = React.useState<WeeklyCalendarData>(
    initialData ?? buildEmptyData(initialBaseDate),
  )
  const [loading, setLoading] = React.useState(!initialData)
  const [error, setError] = React.useState<string | null>(null)
  const [query, setQuery] = React.useState("")
  const [allSearchQuery, setAllSearchQuery] = React.useState("")
  const [allSearchScope, setAllSearchScope] = React.useState<CrossScheduleSearchScope>("all")
  const [allSearchResults, setAllSearchResults] = React.useState<CrossScheduleSearchResult[]>([])
  const [allSearchOpen, setAllSearchOpen] = React.useState(false)
  const [allSearchLoading, setAllSearchLoading] = React.useState(false)
  const [allSearchError, setAllSearchError] = React.useState<string | null>(null)
  const [allSearchHasMore, setAllSearchHasMore] = React.useState(false)
  const [highlightedBlockId, setHighlightedBlockId] = React.useState<string | null>(null)
  const [showUnassignedOnly, setShowUnassignedOnly] = React.useState(true)
  const [machineFilter, setMachineFilter] = React.useState<string>("all")
  const [selectedBlock, setSelectedBlock] = React.useState<ScheduleBlockRow | null>(null)
  const [manualEditor, setManualEditor] = React.useState<ManualJobEditor | null>(null)
  const [selectedUnassignedBlockIds, setSelectedUnassignedBlockIds] = React.useState<Set<string>>(
    () => new Set(),
  )
  const [selectedAssignedBlockIds, setSelectedAssignedBlockIds] = React.useState<Set<string>>(
  () => new Set(),
)

// 追加：タブレット用の割当済み案件選択モード
const [assignedSelectMode, setAssignedSelectMode] = React.useState(false)

  const [draggingBlock, setDraggingBlock] = React.useState<ScheduleBlockRow | null>(null)
  const [unassignedCollapsed, setUnassignedCollapsed] = React.useState(false)

  const [cellMemoAuthenticated, setCellMemoAuthenticated] = React.useState(false)
  const [erpAuthStatus, setErpAuthStatus] = React.useState("ERP認証を確認しています…")

  // ERPメニューから開いたタブだけが、親ウィンドウからログイン情報を受け取る
  React.useEffect(() => {
    let active = true
    let attempts = 0
    let receivedResponse = false
    const nonce = crypto.randomUUID()
    let interval: ReturnType<typeof setInterval> | undefined

    const enableMemo = async () => {
      if (!active) return
      setCellMemoAuthenticated(true)
      setErpAuthStatus("ERPログイン確認済み・備考を編集できます")
      try {
        const refreshed = await fetchWeeklyCalendarData(initialBaseDate)
        if (active) setData(refreshed)
      } catch (error) {
        console.error("備考を含む予定表の再取得に失敗:", error)
      }
    }

    const requestSession = () => {
      if (!window.opener || window.opener.closed) {
        setErpAuthStatus("ERPとタブ間接続できません。ERPの製造メニューから開き直してください")
        if (interval) clearInterval(interval)
        return
      }
      if (attempts >= 8) {
        if (!receivedResponse) setErpAuthStatus("ERPから応答がありません。タブ間通信を確認してください")
        if (interval) clearInterval(interval)
        return
      }
      attempts += 1
      // ここで送るのは使い捨てnonceだけ（認証情報は含まない）。
      // 親ERPの実際のPreview URLが異なる場合も、拒否理由を受け取れるようにする。
      window.opener.postMessage(
        { type: "printing-schedule:auth-request", nonce },
        "*",
      )
    }

    const receiveSession = async (event: MessageEvent) => {
      if (event.source !== window.opener || event.data?.nonce !== nonce) return
      if (!isAllowedErpOrigin(event.origin)) {
        // 想定外の送信元からは、認証情報を受け取らない
        receivedResponse = true
        setErpAuthStatus(`ERPの送信元を確認できません：${event.origin}`)
        if (interval) clearInterval(interval)
        return
      }
      if (event.data?.type === "printing-schedule:auth-error") {
        receivedResponse = true
        const message = event.data.message
        setErpAuthStatus(message === "no-session"
          ? "ERP側の有効なログインが確認できません"
          : message === "origin-mismatch"
          ? `印刷スケジュールのURLがERPの許可先と一致しません。ERPの設定: ${String(event.data.expected ?? "-")} / この画面: ${window.location.origin}`
          : "ERP側の認証取得でエラーが発生しました")
        if (interval) clearInterval(interval)
        return
      }
      if (event.data?.type !== "printing-schedule:auth-response") return
      if (typeof event.data.accessToken !== "string") return
      receivedResponse = true
      setErpAuthStatus("ERP認証情報を受信・検証中…")
      if (interval) clearInterval(interval)
      try {
        const res = await fetch("/api/schedule/auth/session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ accessToken: event.data.accessToken }),
        })
        if (!res.ok) {
          const err = await res.json().catch(() => ({}))
          console.error("ERP認証の引き継ぎに失敗:", err.error ?? res.status)
          setErpAuthStatus(`認証検証エラー HTTP ${res.status}：${String(err.error ?? "不明")}`)
          return
        }
        await enableMemo()
      } catch (error) {
        console.error("ERP認証の引き継ぎに失敗:", error)
        setErpAuthStatus("ERP認証通信エラー")
      }
    }

    window.addEventListener("message", receiveSession)
    void (async () => {
      try {
        const res = await fetch("/api/schedule/auth/session", { cache: "no-store" })
        if (res.ok && (await res.json()).authenticated) {
          await enableMemo()
          return
        }
      } catch (error) {
        console.error("ERPセッションの確認に失敗:", error)
      }
      setErpAuthStatus("ERPのログイン情報を受信しています…")
      requestSession()
      interval = setInterval(requestSession, 1500)
    })()

    return () => {
      active = false
      window.removeEventListener("message", receiveSession)
      if (interval) clearInterval(interval)
    }
  }, [initialBaseDate])


  // 入力中のリクエストを破棄し、入力停止後に週をまたぐ検索を行う
  React.useEffect(() => {
    const q = allSearchQuery.trim()
    if (q.length < 2) {
      setAllSearchResults([])
      setAllSearchHasMore(false)
      setAllSearchError(null)
      setAllSearchLoading(false)
      return
    }

    let disposed = false
    const controller = new AbortController()
    setAllSearchLoading(true)
    setAllSearchError(null)

    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({ q, scope: allSearchScope })
        const response = await fetch(`/api/schedule/search?${params.toString()}`, {
          cache: "no-store",
          signal: controller.signal,
        })
        const payload = await response.json().catch(() => ({}))
        if (!response.ok) throw new Error(payload.error ?? "検索に失敗しました")
        if (disposed) return
        setAllSearchResults((payload.results ?? []) as CrossScheduleSearchResult[])
        setAllSearchHasMore(!!payload.hasMore)
      } catch (error) {
        if (disposed || controller.signal.aborted) return
        setAllSearchResults([])
        setAllSearchHasMore(false)
        setAllSearchError(error instanceof Error ? error.message : "検索に失敗しました")
      } finally {
        if (!disposed) setAllSearchLoading(false)
      }
    }, 400)

    return () => {
      disposed = true
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [allSearchQuery, allSearchScope])

  const isMachineFocused = machineFilter !== "all"
const scheduleCellGrid = isMachineFocused ? SCHEDULE_CELL_GRID_FOCUSED : SCHEDULE_CELL_GRID
const scheduleTableMinWidth = isMachineFocused
  ? SCHEDULE_TABLE_MIN_WIDTH_FOCUSED
  : SCHEDULE_TABLE_MIN_WIDTH
const machineColumnWidth = isMachineFocused
  ? MACHINE_COLUMN_WIDTH_FOCUSED
  : MACHINE_COLUMN_WIDTH
const dayColumnWidthPx = isMachineFocused
  ? DAY_COLUMN_WIDTH_PX_FOCUSED
  : DAY_COLUMN_WIDTH_PX

  const scheduleCellMinHeight = isMachineFocused
  ? SCHEDULE_CELL_MIN_HEIGHT_FOCUSED
  : SCHEDULE_CELL_MIN_HEIGHT

  const topScrollRef = React.useRef<HTMLDivElement | null>(null)
  const bodyScrollRef = React.useRef<HTMLDivElement | null>(null)
  const isSyncingScroll = React.useRef(false)
  const lastAutoScrolledWeekKey = React.useRef<string | null>(null)

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8,
      },
    }),
  )

  const loadData = React.useCallback(
    async (date?: string) => {
      try {
        setLoading(true)
        setError(null)
        const next = await fetchWeeklyCalendarData(date ?? baseDate)
        setData(next)
      } catch (e) {
        setError(e instanceof Error ? e.message : "読み込みに失敗しました")
      } finally {
        setLoading(false)
      }
    },
    [baseDate],
  )

  React.useEffect(() => {
    if (!initialData) {
      void loadData(baseDate)
    }
  }, [initialData, baseDate, loadData])

  const weekRangeLabel = React.useMemo(() => {
    const days = data.weekDays
    if (!days.length) return ""
    return `${days[0].label} ～ ${days[days.length - 1].label}`
  }, [data.weekDays])

  const filteredUnassigned = React.useMemo(() => {
    const q = query.trim().toLowerCase()

    return sortUnassignedManualFirst(data.unassignedBlocks.filter((item) => {
      const haystack = [
        item.unit_name,
        item.part_name,
        item.order_number,
        item.product_name,
        item.customer_name,
        item.plate_size,
        item.manual_kind ? "手動" : null,
        item.manual_requester,
        item.manual_linked_order_number,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()

      if (!showUnassignedOnly) return !q || haystack.includes(q)

      return (!item.machine_id || !item.scheduled_date) && (!q || haystack.includes(q))
    }))
  }, [data.unassignedBlocks, query, showUnassignedOnly])

  const selectedUnassignedBlocks = React.useMemo(() => {
    if (selectedUnassignedBlockIds.size === 0) return []

    const selectedIds = selectedUnassignedBlockIds
    return data.unassignedBlocks.filter((item) => selectedIds.has(item.block_id))
  }, [data.unassignedBlocks, selectedUnassignedBlockIds])

  const selectedUnassignedCount = selectedUnassignedBlocks.length 

  const selectedAssignedBlocks = React.useMemo(() => {
  if (selectedAssignedBlockIds.size === 0) return []

  const blocks: ScheduleBlockRow[] = []

  for (const cell of Object.values(data.cells)) {
    for (const block of cell.blocks) {
      if (selectedAssignedBlockIds.has(block.block_id)) {
        blocks.push(block)
      }
    }
  }

  return blocks
}, [data.cells, selectedAssignedBlockIds])

const selectedAssignedCount = selectedAssignedBlocks.length

  React.useEffect(() => {
    setSelectedUnassignedBlockIds((current) => {
      if (current.size === 0) return current

      const existingIds = new Set(data.unassignedBlocks.map((item) => item.block_id))
      const next = new Set(Array.from(current).filter((id) => existingIds.has(id)))

      if (next.size === current.size) return current
      return next
    })
  }, [data.unassignedBlocks])

  function toggleUnassignedSelection(block: ScheduleBlockRow) {
    setSelectedUnassignedBlockIds((current) => {
      const next = new Set(current)

      if (next.has(block.block_id)) {
        next.delete(block.block_id)
      } else {
        next.add(block.block_id)
      }

      return next
    })
  }

  function toggleAssignedSelection(block: ScheduleBlockRow) {
  setSelectedAssignedBlockIds((current) => {
    const next = new Set(current)

    if (next.has(block.block_id)) {
      next.delete(block.block_id)
    } else {
      next.add(block.block_id)
    }

    return next
  })
}

function clearAssignedSelection() {
  setSelectedAssignedBlockIds(new Set())
}

  function clearUnassignedSelection() {
    setSelectedUnassignedBlockIds(new Set())
  }

  const machineRows = React.useMemo(() => {
    return data.machineRows.filter((row) => {
      if (machineFilter === "all") return true
      return row.machine_id === machineFilter
    })
  }, [data.machineRows, machineFilter])

  // 表示フィルタにかかわらず、その日付に割り当て済みの全印刷機・全勤務を集計。
  // 同じ親印刷指示の1台目に複数ブロックがあっても1回だけ計上する。
  const dailyMqTotals = React.useMemo(() => {
    const totals: Record<string, number> = {}
    const counted = new Set<string>()
    const cells = Object.values(data.cells)
    for (const day of data.weekDays) {
      totals[day.date] = 0
      for (const cell of cells) {
        if (cell.date !== day.date) continue
        for (const block of cell.blocks) {
          if (!block.mq_is_first || !block.mq_key ||
              block.mq_amount == null || !Number.isFinite(block.mq_amount) ||
              counted.has(block.mq_key)) continue
          counted.add(block.mq_key)
          totals[day.date] += block.mq_amount
        }
      }
    }
    return totals
  }, [data.cells, data.weekDays])

  const today = formatYmd(new Date())

  React.useEffect(() => {
    const todayIndex = data.weekDays.findIndex((day) => day.date === today)
    const weekKey = data.weekDays.map((day) => day.date).join("|")

    if (todayIndex < 0 || !weekKey || lastAutoScrolledWeekKey.current === weekKey) {
      return
    }

    lastAutoScrolledWeekKey.current = weekKey

    requestAnimationFrame(() => {
      const scrollLeft = todayIndex * dayColumnWidthPx

      if (topScrollRef.current) {
        topScrollRef.current.scrollLeft = scrollLeft
      }

      if (bodyScrollRef.current) {
        bodyScrollRef.current.scrollLeft = scrollLeft
      }
    })
  }, [data.weekDays, today, dayColumnWidthPx])

  function handleAllSearchResultClick(item: CrossScheduleSearchResult) {
    setAllSearchOpen(false)
    setHighlightedBlockId(item.block_id)
    if (
      item.block_status === "unassigned" ||
      !item.scheduled_date ||
      !item.machine_id
    ) {
      // 未割当は左側リストの絞り込みと位置表示へ
      setUnassignedCollapsed(false)
      setShowUnassignedOnly(true)
      setQuery(item.manual_linked_order_number ?? item.order_number ?? item.product_name ?? item.part_name ?? "")
      return
    }

    // 割当済みは日付と印刷機を選び、その週のセルを表示
    const date = item.scheduled_date.slice(0, 10)
    setMachineFilter(item.machine_id)
    setBaseDate(date)
    void loadData(date)
  }

  // 週のデータが描画された後、検索した案件の位置へスクロール
  React.useEffect(() => {
    if (!highlightedBlockId) return
    const timer = window.setTimeout(() => {
      const el = document.querySelector<HTMLElement>(
        `[data-search-block-id="${highlightedBlockId}"]`,
      )
      el?.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" })
    }, 120)
    return () => window.clearTimeout(timer)
  }, [highlightedBlockId, data, machineFilter, unassignedCollapsed, query])

  const goWeek = (direction: -1 | 1) => {
    setHighlightedBlockId(null)
    const base = new Date(baseDate)
    base.setDate(base.getDate() + direction * 7)
    const next = formatYmd(base)
    setBaseDate(next)
    void loadData(next)
  }

  const goCurrentWeek = () => {
    setHighlightedBlockId(null)
    const next = formatYmd(new Date())
    setBaseDate(next)
    void loadData(next)
  }

  async function handleImportLegacyData() {
  if (!confirm("基幹データから未割当案件を取り込みますか？")) return

  try {
    setLoading(true)
    setError(null)

    const res = await fetch("/api/schedule/import-legacy", {
      method: "POST",
    })

    const body = await res.json().catch(() => ({}))

    if (!res.ok) {
      throw new Error(body.error ?? "基幹データの取込に失敗しました")
    }

    await loadData(baseDate)

    alert("基幹データの取込が完了しました。")
  } catch (e) {
    setError(e instanceof Error ? e.message : "基幹データの取込に失敗しました")
  } finally {
    setLoading(false)
  }
}

  function syncScroll(source: "top" | "body") {
    if (isSyncingScroll.current) return

    const top = topScrollRef.current
    const body = bodyScrollRef.current
    if (!top || !body) return

    isSyncingScroll.current = true

    if (source === "top") {
      body.scrollLeft = top.scrollLeft
    } else {
      top.scrollLeft = body.scrollLeft
    }

    requestAnimationFrame(() => {
      isSyncingScroll.current = false
    })
  }

  async function handleToggleProgress(
    block: ScheduleBlockRow,
    field: ProgressField,
    checked: boolean,
  ) {
    const previousData = data
    const scope = field === "printing_completed" ? "block" : "print_item"

    setData((current) =>
      updateBlockInCalendarData(current, block, { [field]: checked }, { scope }),
    )

    const endpoint =
      field === "printing_completed"
        ? `/api/schedule/print-unit/${block.print_unit_id}/progress`
        : `/api/schedule/print-item/${block.print_item_id}/progress`

    const res = await fetch(endpoint, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ [field]: checked }),
    })

    if (!res.ok) {
      setData(previousData)
      alert("進捗の保存に失敗しました。")
    }
  }

  async function handleSaveMq(block: ScheduleBlockRow, value: string) {
    if (!block.mq_key || !block.mq_is_first) {
      throw new Error("MQの対象行が不正です")
    }

    const response = await fetch("/api/schedule/mq", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: block.mq_key, amount: value }),
    })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) {
      throw new Error(body.error ?? "MQの保存に失敗しました")
    }

    const amount = body.data?.amount == null ? null : Number(body.data.amount)
    const origin = (body.data?.origin ?? "missing") as ScheduleBlockRow["mq_origin"]
    const mqKey = block.mq_key
    setData((current) => ({
      ...current,
      cells: Object.fromEntries(Object.entries(current.cells).map(([key, cell]) => [
        key,
        {
          ...cell,
          blocks: cell.blocks.map((item) =>
            item.mq_key === mqKey && item.mq_is_first
              ? { ...item, mq_amount: amount, mq_origin: origin }
              : item
          ),
        },
      ])),
    }))
  }

  async function handleSaveNote(block: ScheduleBlockRow, note: string) {
    const previousData = data

    setData((current) => updateBlockInCalendarData(current, block, { block_note: note }))

    const res = await fetch(`/api/schedule/block/${block.block_id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ note }),
    })

    if (!res.ok) {
      setData(previousData)
      alert("特記の保存に失敗しました。")
    }
  }

  async function handleWorkTimeAction(
  block: ScheduleBlockRow,
  action: "start" | "stop" | "clear",
) {
  const previousData = data

  try {
    setLoading(true)
    setError(null)

    const res = await fetch(`/api/schedule/block/${block.block_id}/work-time`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ action }),
    })

    const body = await res.json().catch(() => ({}))

    if (!res.ok) {
  throw new Error(body.error ?? "作業時間の保存に失敗しました")
}

if (action === "start" || action === "stop") {
  setSelectedBlock(null)
  await refreshDataSilently(baseDate)
  return
}

await refreshDataSilently(baseDate)

if (selectedBlock?.block_id === block.block_id) {
  setSelectedBlock((current) =>
    current
      ? {
          ...current,
          actual_start_at: body.data?.actual_start_at ?? null,
          actual_end_at: body.data?.actual_end_at ?? null,
          actual_work_minutes: body.data?.actual_work_minutes ?? null,
          printing_completed:
            body.data?.printing_completed ?? current.printing_completed,
          unit_status: body.data?.unit_status ?? current.unit_status,
        }
      : current,
  )
}
  } catch (e) {
    setData(previousData)
    setError(e instanceof Error ? e.message : "作業時間の保存に失敗しました")
  } finally {
    setLoading(false)
  }
}

  async function handleMoveBlockOrder(block: ScheduleBlockRow, direction: "up" | "down") {
  if (!block.machine_id || !block.scheduled_date || !block.shift_category) return

  const key = makeCellKey(block.machine_id, block.shift_category, block.scheduled_date)
  const currentCell = data.cells[key]
  if (!currentCell) return

  const sortedBlocks = [...currentCell.blocks].sort(compareScheduleBlocks)

  const currentIndex = sortedBlocks.findIndex((b) => b.block_id === block.block_id)
  if (currentIndex < 0) return

  const targetIndex = direction === "up" ? currentIndex - 1 : currentIndex + 1
  if (targetIndex < 0 || targetIndex >= sortedBlocks.length) return

  const reorderedBlocks = [...sortedBlocks]
  const [moved] = reorderedBlocks.splice(currentIndex, 1)
  reorderedBlocks.splice(targetIndex, 0, moved)

  const resequencedBlocks = reorderedBlocks.map((item, index) => ({
    ...item,
    sequence_no: index + 1,
  }))

  const previousData = data

  setData((current) =>
    resequenceCellBlocksInCalendarData(
      current,
      block.machine_id!,
      block.shift_category as "day" | "night",
      block.scheduled_date!,
      resequencedBlocks,
    ),
  )

  const results = await Promise.all(
    resequencedBlocks.map((item) =>
      fetch(`/api/schedule/block/${item.block_id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sequence_no: item.sequence_no,
        }),
      }),
    ),
  )

  if (results.some((res) => !res.ok)) {
    setData(previousData)
    alert("順番の保存に失敗しました。")
    return
  }

  await refreshDataSilently(baseDate)
}

  async function updateBlockAssignment({
    block,
    machineId,
    date,
    shiftCategory,
    sequenceNo,
  }: {
    block: ScheduleBlockRow
    machineId: string | null
    date: string | null
    shiftCategory: "day" | "night" | null
    sequenceNo?: number | null
  }) {
    const isUnassign = !machineId || !date || !shiftCategory

    const res = await fetch(`/api/schedule/block/${block.block_id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        isUnassign
          ? {
              machine_id: null,
              scheduled_date: null,
              shift_category: null,
              sequence_no: null,
              status: "unassigned",
            }
          : {
              machine_id: machineId,
              scheduled_date: date,
              shift_category: shiftCategory,
              sequence_no: sequenceNo ?? null,
              status: "assigned",
            },
      ),
    })

    if (!res.ok) {
      alert(isUnassign ? "未割当への戻し処理に失敗しました。" : "割当の保存に失敗しました。")
      return false
    }

    return true
  }

  async function refreshDataSilently(date?: string) {
    try {
      const next = await fetchWeeklyCalendarData(date ?? baseDate)
      setData(next)
    } catch {
      // 楽観的更新後の同期に失敗しても、操作自体は成功している可能性があるため表示は維持します
    }
  }

  async function handleAssignBlocksToCell({
    blocks,
    machineId,
    date,
    shiftCategory,
  }: {
    blocks: ScheduleBlockRow[]
    machineId: string
    date: string
    shiftCategory: "day" | "night"
  }) {
    if (blocks.length === 0) return

    const previousData = data
    const startSequenceNo = getNextSequenceNo(data, machineId, shiftCategory, date)

    setData((current) =>
      blocks.reduce((nextData, block, index) => {
        return moveBlockInCalendarData(nextData, block, {
          machineId,
          date,
          shiftCategory,
          sequenceNo: startSequenceNo + index,
        })
      }, current),
    )
    clearUnassignedSelection()

    const results = await Promise.all(
      blocks.map((block, index) =>
        updateBlockAssignment({
          block,
          machineId,
          date,
          shiftCategory,
          sequenceNo: startSequenceNo + index,
        }),
      ),
    )

    if (results.some((ok) => !ok)) {
      setData(previousData)
      return
    }

    await refreshDataSilently(baseDate)
  }

  async function handleAssignBlockToCell({
    block,
    machineId,
    date,
    shiftCategory,
  }: {
    block: ScheduleBlockRow | null
    machineId: string
    date: string
    shiftCategory: "day" | "night"
  }) {
    const blocks = selectedUnassignedBlocks.length > 0 ? selectedUnassignedBlocks : block ? [block] : []

    await handleAssignBlocksToCell({
      blocks,
      machineId,
      date,
      shiftCategory,
    })
  }

  function handleDragStart(event: DragStartEvent) {
    const data = event.active.data.current as DragBlockData | undefined
    if (data?.block) setDraggingBlock(data.block)
  }

  async function handleDragEnd(event: DragEndEvent) {
    const dragData = event.active.data.current as DragBlockData | undefined
    const dropData = event.over?.data.current as ScheduleCellDropData | UnassignedDropData | undefined

    setDraggingBlock(null)

    if (!dragData?.block || !dropData) return

    const previousData = data

    if (dropData.type === "schedule-cell") {
      const blocksToMove =
  dragData.source === "unassigned" &&
  selectedUnassignedBlockIds.has(dragData.block.block_id)
    ? selectedUnassignedBlocks
    : dragData.source === "assigned" &&
        selectedAssignedBlockIds.has(dragData.block.block_id)
      ? selectedAssignedBlocks
      : [dragData.block]

      const startSequenceNo = getNextSequenceNo(
        data,
        dropData.machineId,
        dropData.shiftCategory,
        dropData.date,
      )

      setData((current) =>
        blocksToMove.reduce((nextData, block, index) => {
          return moveBlockInCalendarData(nextData, block, {
            machineId: dropData.machineId,
            date: dropData.date,
            shiftCategory: dropData.shiftCategory,
            sequenceNo: startSequenceNo + index,
          })
        }, current),
      )
      clearUnassignedSelection()
      clearAssignedSelection()

      const results = await Promise.all(
        blocksToMove.map((block, index) =>
          updateBlockAssignment({
            block,
            machineId: dropData.machineId,
            date: dropData.date,
            shiftCategory: dropData.shiftCategory,
            sequenceNo: startSequenceNo + index,
          }),
        ),
      )

      if (results.some((ok) => !ok)) {
        setData(previousData)
        return
      }

      await refreshDataSilently(baseDate)
      return
    }

    if (dropData.type === "unassigned-area" && dragData.source === "assigned") {
      setData((current) =>
        moveBlockInCalendarData(current, dragData.block, {
          machineId: null,
          date: null,
          shiftCategory: null,
        }),
      )
      setSelectedBlock(null)

      const ok = await updateBlockAssignment({
        block: dragData.block,
        machineId: null,
        date: null,
        shiftCategory: null,
      })

      if (!ok) {
        setData(previousData)
        return
      }

      await refreshDataSilently(baseDate)
    }
  }

  async function handleUnassignBlock(block: ScheduleBlockRow) {
    if (!confirm("この案件を未割当に戻しますか？")) return

    const previousData = data

    setData((current) =>
      moveBlockInCalendarData(current, block, {
        machineId: null,
        date: null,
        shiftCategory: null,
      }),
    )
    setSelectedBlock(null)

    const ok = await updateBlockAssignment({
      block,
      machineId: null,
      date: null,
      shiftCategory: null,
    })

    if (!ok) {
      setData(previousData)
      return
    }

    await refreshDataSilently(baseDate)
  }

  async function handleUnassignCellBlocks(blocks: ScheduleBlockRow[]) {
  if (blocks.length === 0) return

  const label = `${blocks[0]?.machine_name ?? ""} / ${blocks[0]?.scheduled_date ?? ""} / ${blocks[0]?.shift_label ?? ""}`

  if (!confirm(`このセルの案件 ${blocks.length}件を未割当に戻しますか？\n\n${label}`)) {
    return
  }

  const previousData = data
  const blockIds = blocks.map((block) => block.block_id)

  try {
    setLoading(true)
    setError(null)

    let nextData = data
    for (const block of blocks) {
      nextData = moveBlockInCalendarData(nextData, block, {
        machineId: null,
        date: null,
        shiftCategory: null,
      })
    }
    setData(nextData)

    const res = await fetch("/api/schedule/blocks/unassign", {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ blockIds }),
    })

    const body = await res.json().catch(() => ({}))

    if (!res.ok) {
      throw new Error(body.error ?? "一括未割当処理に失敗しました")
    }

    await refreshDataSilently(baseDate)
  } catch (e) {
    setData(previousData)
    setError(e instanceof Error ? e.message : "一括未割当処理に失敗しました")
  } finally {
    setLoading(false)
  }
}

async function handleUnassignSelectedAssignedBlocks(blocks: ScheduleBlockRow[]) {
  const selectedBlocks = blocks.filter((block) =>
    selectedAssignedBlockIds.has(block.block_id),
  )

  if (selectedBlocks.length === 0) return

  if (!confirm(`選択中の${selectedBlocks.length}件を未割当に戻しますか？`)) {
    return
  }

  const previousData = data
  const blockIds = selectedBlocks.map((block) => block.block_id)

  try {
    setLoading(true)
    setError(null)

    let nextData = data

    for (const block of selectedBlocks) {
      nextData = moveBlockInCalendarData(nextData, block, {
        machineId: null,
        date: null,
        shiftCategory: null,
      })
    }

    setData(nextData)

    const res = await fetch("/api/schedule/blocks/unassign", {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ blockIds }),
    })

    const body = await res.json().catch(() => ({}))

    if (!res.ok) {
      throw new Error(body.error ?? "選択案件の未割当処理に失敗しました")
    }

    setSelectedAssignedBlockIds(new Set())
    await refreshDataSilently(baseDate)
  } catch (e) {
    setData(previousData)
    setError(e instanceof Error ? e.message : "選択案件の未割当処理に失敗しました")
  } finally {
    setLoading(false)
  }
}

  async function handleCancelUnassignedBlock(block: ScheduleBlockRow) {
  if (block.manual_kind) {
    setManualEditor({ mode: "edit", block })
    return
  }
  const label = `${block.order_number ?? ""} / ${block.product_name ?? block.unit_name ?? ""}`

  if (!confirm(`この未割当案件をリストから削除しますか？\n\n${label}`)) {
    return
  }

  try {
    setLoading(true)
    setError(null)

    const res = await fetch(`/api/schedule/block/${block.block_id}/cancel`, {
      method: "PATCH",
    })

    const body = await res.json().catch(() => ({}))

    if (!res.ok) {
      throw new Error(body.error ?? "未割当案件の削除に失敗しました")
    }

    setSelectedUnassignedBlockIds((prev) => {
      const next = new Set(prev)
      next.delete(block.block_id)
      return next
    })

    await loadData(baseDate)
  } catch (e) {
    setError(e instanceof Error ? e.message : "未割当案件の削除に失敗しました")
  } finally {
    setLoading(false)
  }
}

async function handleCancelSelectedUnassignedBlocks() {
  const blockIds = Array.from(selectedUnassignedBlockIds)

  if (selectedUnassignedBlocks.some(block => block.manual_kind)) {
    setError("手動案件は各案件の編集画面から個別に取り消してください")
    return
  }
  if (blockIds.length === 0) return

  if (!confirm(`選択中の${blockIds.length}件を未割当リストから削除しますか？`)) {
    return
  }

  try {
    setLoading(true)
    setError(null)

    const res = await fetch("/api/schedule/blocks/cancel", {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ blockIds }),
    })

    const body = await res.json().catch(() => ({}))

    if (!res.ok) {
      throw new Error(body.error ?? "未割当案件の一括削除に失敗しました")
    }

    setSelectedUnassignedBlockIds(new Set())
    await loadData(baseDate)
  } catch (e) {
    setError(e instanceof Error ? e.message : "未割当案件の一括削除に失敗しました")
  } finally {
    setLoading(false)
  }
}

  return (
    <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
      <div
  className={`grid h-[calc(100vh-80px)] min-h-[820px] gap-0 overflow-hidden rounded-2xl border bg-white shadow-sm ${
    unassignedCollapsed ? "grid-cols-[48px_1fr]" : "grid-cols-[420px_1fr]"
  }`}
>
        <DroppableUnassignedArea active={!!draggingBlock && !!draggingBlock.machine_id}>
  {unassignedCollapsed ? (
    <aside className="flex h-full min-h-0 flex-col items-center border-r bg-slate-50 px-1 py-3">
      <button
        type="button"
        onClick={() => setUnassignedCollapsed(false)}
        className="rounded-md border bg-white px-2 py-2 text-xs font-bold text-slate-700 shadow-sm hover:bg-slate-100"
        title="未割当案件を表示"
      >
        開
      </button>

      <div className="mt-4 text-[11px] font-bold text-slate-500 [writing-mode:vertical-rl]">
        未割当
      </div>

      {filteredUnassigned.length > 0 ? (
        <div className="mt-4 rounded-full bg-red-500 px-2 py-0.5 text-[10px] font-bold text-white">
          {filteredUnassigned.length}
        </div>
      ) : null}
    </aside>
  ) : (
    <aside className="flex h-full min-h-0 flex-col overflow-hidden border-r bg-white">
      <div className="shrink-0 border-b p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold tracking-tight">未割当案件</h2>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setUnassignedCollapsed(true)}
          >
            閉じる
          </Button>
        </div>

        <div className="relative mt-3">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="検索…"
            className="pl-9"
          />
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">フィルタ:</span>
          <Button
            variant={showUnassignedOnly ? "secondary" : "outline"}
            size="sm"
            onClick={() => setShowUnassignedOnly((v) => !v)}
          >
            未割当のみ
          </Button>
        </div>

        {selectedUnassignedCount > 0 ? (
          <div className="mt-3 rounded-md border border-blue-300 bg-blue-50 p-2 text-xs text-blue-900">
            <div className="flex items-center justify-between gap-2">
              <div className="font-bold">{selectedUnassignedCount}件選択中</div>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={clearUnassignedSelection}
                >
                  選択解除
                </Button>

                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  onClick={() => void handleCancelSelectedUnassignedBlocks()}
                  disabled={selectedUnassignedBlocks.some(block => block.manual_kind)}
                  title={selectedUnassignedBlocks.some(block => block.manual_kind) ? "手動案件は編集画面から個別に取消" : undefined}
                >
                  選択分を削除
                </Button>
              </div>
            </div>

            <div
              className="mt-1 truncate"
              title={selectedUnassignedBlocks
                .map((item) => item.product_name ?? item.unit_name)
                .join(" / ")}
            >
              {selectedUnassignedBlocks[0]?.unit_name} /{" "}
              {selectedUnassignedBlocks[0]?.product_name ?? "-"}
              {selectedUnassignedCount > 1
                ? ` ほか${selectedUnassignedCount - 1}件`
                : ""}
            </div>

            <div className="mt-1 text-[11px] text-blue-800">
              この状態で右の予定セルをクリックすると、選択した案件をまとめて割当できます。
            </div>
          </div>
        ) : (
          <div className="mt-3 rounded-md border border-slate-200 bg-slate-50 p-2 text-xs text-slate-600">
            未割当案件を複数選択、またはドラッグして、右の予定セルに割当できます。
          </div>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-scroll overscroll-contain">
        {filteredUnassigned.length === 0 ? (
          <div className="p-6 text-sm text-muted-foreground">
            未割当案件はありません。
          </div>
        ) : (
          <div className="divide-y">
            {filteredUnassigned.map((item) => (
              <DraggableBlock
                key={item.block_id}
                block={item}
                source="unassigned"
                selected={selectedUnassignedBlockIds.has(item.block_id) || highlightedBlockId === item.block_id}
                onSelect={() => toggleUnassignedSelection(item)}
              >
                <UnassignedBlockCard
                  item={item}
                  selected={selectedUnassignedBlockIds.has(item.block_id) || highlightedBlockId === item.block_id}
                  onCancel={() => handleCancelUnassignedBlock(item)}
                />
              </DraggableBlock>
            ))}
          </div>
        )}
      </div>
    </aside>
  )}
</DroppableUnassignedArea>

        <section className="flex min-w-0 flex-col overflow-hidden">
          <div role="status" className={`border-b px-3 py-1 text-[11px] ${cellMemoAuthenticated ? "bg-green-50 text-green-800" : "bg-amber-50 text-amber-800"}`}>
            備考編集の認証状態：{erpAuthStatus}
          </div>
          <div className="flex items-center justify-between gap-3 border-b p-3">
            <div className="flex items-center gap-2">
              <Button variant="outline" size="icon" onClick={() => goWeek(-1)}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <div className="min-w-[140px] text-center text-xl font-bold">{weekRangeLabel}</div>
              <Button variant="secondary" onClick={goCurrentWeek}>今週</Button>
              <Button variant="outline" size="icon" onClick={() => goWeek(1)}>
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>

            <div className="flex items-center gap-2">
              <Select value={machineFilter} onValueChange={setMachineFilter}>
                <SelectTrigger className="w-[160px]">
                  <SelectValue placeholder="全印刷機" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">全印刷機</SelectItem>
                  {Array.from(new Map(data.machineRows.map((m) => [m.machine_id, m])).values()).map((m) => (
                    <SelectItem key={m.machine_id} value={m.machine_id}>
                      {m.machine_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Button
  type="button"
  variant={assignedSelectMode ? "secondary" : "outline"}
  onClick={() => {
    setAssignedSelectMode((v) => !v)
    if (assignedSelectMode) {
      clearAssignedSelection()
    }
  }}
>
  {assignedSelectMode ? "選択モード中" : "選択モード"}
</Button>

{selectedAssignedCount > 0 ? (
  <span className="text-sm font-bold text-blue-700">
    選択中 {selectedAssignedCount}件
  </span>
) : null}

              <Button
                type="button"
                onClick={() => setManualEditor({ mode: "create" })}
                disabled={!cellMemoAuthenticated || loading || !data.manualJobsAvailable}
                title={!data.manualJobsAvailable ? "手動案件のDB準備が必要です" : undefined}
              >
                ＋ 手動案件登録
              </Button>
              <Button
  variant="secondary"
  onClick={() => void handleImportLegacyData()}
  disabled={loading}
>
  基幹データ取込
</Button>

              <Button variant="outline" onClick={() => void loadData(baseDate)}>
                <RefreshCw className="mr-2 h-4 w-4" />
                表示更新
              </Button>
            </div>
          </div>

          {/* 左側の未割当検索とは独立した、週をまたぐ全案件検索 */}
          <div className="flex flex-wrap items-center gap-3 border-b bg-slate-50 px-3 py-2">
            <div className="relative min-w-[240px] flex-1 max-w-[550px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <Input
                aria-label="全案件検索"
                value={allSearchQuery}
                onChange={(event) => {
                  setAllSearchQuery(event.target.value)
                  setAllSearchOpen(true)
                }}
                onFocus={() => setAllSearchOpen(true)}
                placeholder="全案件検索：受注番号・品名・得意先・部品など"
                className="h-9 bg-white pl-9"
              />
            </div>
            <div className="flex flex-wrap items-center gap-1" role="group" aria-label="検索対象">
              {([
                ["all", "すべて"],
                ["unassigned", "未割当"],
                ["assigned", "割当済み"],
              ] as const).map(([scope, label]) => (
                <button
                  key={scope}
                  type="button"
                  onClick={() => {
                    setAllSearchScope(scope)
                    setAllSearchOpen(true)
                  }}
                  className={`rounded-md border px-2 py-1.5 text-xs font-semibold ${
                    allSearchScope === scope
                      ? "border-blue-500 bg-blue-100 text-blue-800"
                      : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  {label}
                </button>
              ))}
              {allSearchOpen ? (
                <button
                  type="button"
                  onClick={() => setAllSearchOpen(false)}
                  className="ml-2 rounded border border-slate-300 bg-white px-2 py-1.5 text-xs hover:bg-slate-100"
                >
                  閉じる
                </button>
              ) : null}
            </div>
          </div>

          {allSearchOpen ? (
            <div className="border-b bg-white px-3 py-2 text-xs">
              {allSearchQuery.trim().length < 2 ? (
                <div className="py-2 text-slate-500">2文字以上入力すると、未割当・割当済み案件を週をまたいで検索します。</div>
              ) : allSearchLoading ? (
                <div className="py-2 text-slate-600">検索中…</div>
              ) : allSearchError ? (
                <div className="py-2 text-red-600">{allSearchError}</div>
              ) : allSearchResults.length === 0 ? (
                <div className="py-2 text-slate-500">該当する案件が見つかりませんでした。</div>
              ) : (
                <>
                  <div className="mb-2 text-slate-600">
                    {allSearchResults.length}件表示
                    {allSearchHasMore ? "（ほかにも該当があります。検索語を絞ってください）" : ""}
                    <span className="ml-2">案件を押すと該当位置へ移動します。</span>
                  </div>
                  <div className="max-h-[300px] overflow-y-auto rounded border border-slate-200">
                    {allSearchResults.map((item) => {
                      const isUnassigned =
                        item.block_status === "unassigned" ||
                        !item.scheduled_date ||
                        !item.machine_id
                      return (
                        <button
                          key={item.block_id}
                          type="button"
                          onClick={() => handleAllSearchResultClick(item)}
                          className="block w-full border-b border-slate-200 px-3 py-2 text-left last:border-0 hover:bg-blue-50 focus:bg-blue-50 focus:outline-none"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-bold text-slate-900">
                              {item.manual_kind ? (item.manual_linked_order_number ? "手動 "+item.manual_linked_order_number : "手動") : item.order_number ?? "番号なし"}　{item.product_name ?? "-"}
                            </span>
                            <span className={`rounded px-2 py-0.5 font-semibold ${
                              isUnassigned ? "bg-orange-100 text-orange-800" : "bg-blue-100 text-blue-800"
                            }`}>
                              {isUnassigned
                                ? "未割当"
                                : `${item.scheduled_date?.slice(0, 10)} ／ ${item.machine_name ?? "印刷機不明"} ／ ${item.shift_category === "night" ? "夜勤" : "日勤"}`}
                            </span>
                          </div>
                          <div className="mt-1 text-slate-600">
                            {item.part_name ?? item.unit_name ?? "-"}
                            {item.customer_name ? ` ／ ${item.customer_name}` : ""}
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </>
              )}
            </div>
          ) : null}

          {error ? <div className="p-4 text-sm text-red-600">{error}</div> : null}

          <div
            ref={topScrollRef}
            onScroll={() => syncScroll("top")}
            className="h-5 overflow-x-auto overflow-y-hidden border-b bg-slate-50"
          >
            <div className={`h-1 ${scheduleTableMinWidth}`} />
          </div>

          <div
            ref={bodyScrollRef}
            onScroll={() => syncScroll("body")}
            className="relative flex-1 overflow-auto bg-white"
          >
            <table className={`${scheduleTableMinWidth} border-separate border-spacing-0 ${isMachineFocused ? "text-[12px]" : "text-[11px]"}`}>
              <thead className="bg-white">
                <tr>
                  <th
                    className={`sticky left-0 top-0 z-30 h-16 ${machineColumnWidth} border border-slate-300 bg-[#f7f7f7] px-3 py-3 text-left text-sm font-bold whitespace-nowrap shadow-[inset_-1px_0_0_#cbd5e1,inset_0_-1px_0_#cbd5e1,4px_0_6px_rgba(15,23,42,0.10)]`}
                  >
                    印刷機
                  </th>
                  {data.weekDays.map((day) => (
  <th
    key={day.date}
    className="sticky top-0 z-20 h-16 border border-slate-300 px-1 py-2 text-center font-bold shadow-[inset_0_-1px_0_#cbd5e1,inset_-1px_0_0_#cbd5e1]"
style={{
  minWidth: `${dayColumnWidthPx}px`,
  backgroundColor: getWeekdayHeaderColor(day.weekday),
}}
  >
    <div className="flex items-center justify-between gap-6 px-2">
      <span className="whitespace-nowrap text-[20px]">{day.label}（{day.weekday}）</span>
      <span className="whitespace-nowrap text-[20px] font-bold">
        TOTAL MQ：{(dailyMqTotals[day.date] ?? 0).toLocaleString("ja-JP")}円
      </span>
    </div>
  </th>
))}
                </tr>
              </thead>

              <tbody>
                {machineRows.map((row) => (
                  <tr key={`${row.machine_id}-${row.shift_category}`}>
                    <td
  className={`sticky left-0 z-10 ${machineColumnWidth} border border-slate-300 bg-white px-2 py-2 align-top font-bold whitespace-nowrap shadow-[inset_-1px_0_0_#cbd5e1,inset_0_-1px_0_#cbd5e1,4px_0_6px_rgba(15,23,42,0.08)]`}
  style={{ height: scheduleCellMinHeight }}
>
  <div className={`${isMachineFocused ? "text-[16px]" : "text-[13px]"} font-bold leading-tight`}>
  {row.machine_name}
</div>
<div className={`mt-1 ${isMachineFocused ? "text-[13px]" : "text-[12px]"} text-muted-foreground`}>
  {row.shift_label}
</div>
</td>

                    {data.weekDays.map((day) => {
                      const key = makeCellKey(row.machine_id, row.shift_category, day.date)
                      const cell = data.cells[key]

                      return (
                        <td
                          key={key}
                          className={`border border-slate-300 align-top p-0 ${
                            day.date === today ? "bg-sky-50/40" : "bg-white"
                          }`}
                        >
                          <DroppableScheduleCell
                            machineId={row.machine_id}
                            date={day.date}
                            shiftCategory={row.shift_category}
                            active={selectedUnassignedCount > 0 || !!draggingBlock}
                            minHeight={scheduleCellMinHeight}
                            onClick={() =>
                              handleAssignBlockToCell({
                                block: null,
                                machineId: row.machine_id,
                                date: day.date,
                                shiftCategory: row.shift_category,
                              })
                            }
                          >
                            {loading ? (
                              <div className="pt-6 text-center text-xs text-muted-foreground">読み込み中…</div>
                            ) : cell?.blocks.length ? (
                              <>
                                <div className="flex items-center justify-between border-b border-slate-300 bg-slate-50 px-2 py-1">
  <div className="text-[11px] font-bold text-slate-700">
    {cell.blocks.length}件
    {cell.blocks.some((block) => selectedAssignedBlockIds.has(block.block_id)) ? (
      <span className="ml-2 text-blue-700">
        選択中 {
          cell.blocks.filter((block) => selectedAssignedBlockIds.has(block.block_id)).length
        }件
      </span>
    ) : null}
  </div>

  <div className="flex items-center gap-1">
    {cell.blocks.some((block) => selectedAssignedBlockIds.has(block.block_id)) ? (
      <>
        <button
          type="button"
          className="rounded border border-blue-300 bg-blue-50 px-2 py-0.5 text-[11px] font-bold text-blue-700 hover:bg-blue-100"
          onClick={(e) => {
            e.stopPropagation()
            void handleUnassignSelectedAssignedBlocks(cell.blocks)
          }}
        >
          選択分を未割当へ
        </button>

        <button
          type="button"
          className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] text-slate-600 hover:bg-slate-100"
          onClick={(e) => {
            e.stopPropagation()
            clearAssignedSelection()
          }}
        >
          選択解除
        </button>
      </>
    ) : null}

    <button
      type="button"
      className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] text-slate-700 hover:bg-slate-100"
      onClick={(e) => {
        e.stopPropagation()
        void handleUnassignCellBlocks(cell.blocks)
      }}
    >
      このセルを未割当へ
    </button>
  </div>
</div>

<ScheduleCellHeader
  gridClass={scheduleCellGrid}
  focused={isMachineFocused}
/>

<div className="space-y-0">
  {[...cell.blocks]
    .sort(compareScheduleBlocks)
    .map((block, index, sortedBlocks) => (
      <DraggableBlock key={block.block_id} block={block} source="assigned">
        <ScheduleCellItem
          block={block}
          gridClass={scheduleCellGrid}
          focused={isMachineFocused}
          selected={selectedAssignedBlockIds.has(block.block_id) || highlightedBlockId === block.block_id}
          canMoveUp={isSameScheduleGroup(block, sortedBlocks[index - 1])}
          canMoveDown={isSameScheduleGroup(block, sortedBlocks[index + 1])}
          onMoveUp={() => handleMoveBlockOrder(block, "up")}
          onMoveDown={() => handleMoveBlockOrder(block, "down")}
          onClick={(event) => {
  if (assignedSelectMode || event.ctrlKey || event.metaKey) {
    toggleAssignedSelection(block)
    return
  }

  setSelectedBlock(block)
}}
          onToggleProgress={(field, checked) =>
            handleToggleProgress(block, field, checked)
          }
          onSaveNote={(note) => handleSaveNote(block, note)}
          onSaveMq={(value) => handleSaveMq(block, value)}
        />
      </DraggableBlock>
    ))}
</div>
                              </>
                            ) : (
                              <div className="pt-6 text-center text-xs text-muted-foreground">-</div>
                            )}
                            {!loading && (
                              <ScheduleCellMemo
                                key={key}
                                machineId={row.machine_id}
                                date={day.date}
                                shiftCategory={row.shift_category}
                                value={cell?.memo ?? ""}
                                enabled={cellMemoAuthenticated}
                              />
                            )}
                          </DroppableScheduleCell>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <Dialog open={!!selectedBlock} onOpenChange={(open) => !open && setSelectedBlock(null)}>
          <DialogContent className="z-[100] max-h-[90vh] max-w-3xl overflow-y-auto">
            <DialogHeader>
              <DialogTitle>案件詳細</DialogTitle>
            </DialogHeader>

            {selectedBlock ? (
  <>
    {/* 重要情報 */}
<div className="rounded-xl border bg-slate-50 p-3">
  <div className="grid gap-2 md:grid-cols-[120px_1fr]">
    <Info
      label="受注番号"
      value={getSafeOrderNumber(selectedBlock)}
      compact
    />

    <Info
      label="品名"
      value={selectedBlock.product_name}
      compact
      strong
    />
  </div>
</div>

    {selectedBlock.manual_kind && (
      <div className="mt-3 grid gap-2 rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm">
        <div className="font-semibold text-blue-900">手動案件 ／ {selectedBlock.manual_kind}{selectedBlock.manual_side==="front"?"（表面）":selectedBlock.manual_side==="back"?"（裏面）":""}</div>
        <div className="break-all text-xs">管理ID：{selectedBlock.print_item_id}</div>
        <div>依頼者：{selectedBlock.manual_requester || "未入力"} ／ 予定時間：{selectedBlock.manual_estimated_minutes ? selectedBlock.manual_estimated_minutes + "分" : "未入力"}</div>
        <div>MQ：{selectedBlock.manual_mq_enabled ? "有償・手入力" : "集計対象外"}{selectedBlock.manual_linked_order_number ? " ／ 関連受注 " + selectedBlock.manual_linked_order_number : ""}</div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" disabled={!cellMemoAuthenticated || !data.manualJobsAvailable}
            onClick={() => {setManualEditor({mode:"edit",block:selectedBlock});setSelectedBlock(null)}}>手動案件の編集・取消</Button>
          <Button type="button" variant="outline" size="sm" disabled={!cellMemoAuthenticated || !data.manualJobsAvailable}
            onClick={() => {setManualEditor({mode:"link",block:selectedBlock});setSelectedBlock(null)}}>正式受注と関連付け</Button>
        </div>
      </div>
    )}

    {/* 作業記録 */}
    <div className="mt-4 rounded-xl border bg-white p-4">
  <div className="mb-3 text-sm font-bold">作業記録</div>

  {/* ボタンを大きく表示 */}
  <div className="grid grid-cols-2 gap-3">
    <Button
      type="button"
      variant="secondary"
      className="h-14 bg-green-600 text-base font-bold text-white hover:bg-green-700"
      onClick={() => void handleWorkTimeAction(selectedBlock, "start")}
      disabled={!!selectedBlock.actual_start_at && !selectedBlock.actual_end_at}
    >
      作業開始
    </Button>

    <Button
      type="button"
      variant="secondary"
      className="h-14 bg-red-600 text-base font-bold text-white hover:bg-red-700"
      onClick={() => void handleWorkTimeAction(selectedBlock, "stop")}
      disabled={!selectedBlock.actual_start_at || !!selectedBlock.actual_end_at}
    >
      作業終了
    </Button>
  </div>

  {/* 時刻表示は小さく */}
  <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
    <div className="rounded-md border bg-slate-50 px-2 py-1.5">
      <div className="text-[10px] text-muted-foreground">開始時刻</div>
      <div className="mt-0.5 font-medium">
        {formatDateTimeJP(selectedBlock.actual_start_at)}
      </div>
    </div>

    <div className="rounded-md border bg-slate-50 px-2 py-1.5">
      <div className="text-[10px] text-muted-foreground">停止時刻</div>
      <div className="mt-0.5 font-medium">
        {formatDateTimeJP(selectedBlock.actual_end_at)}
      </div>
    </div>

    <div className="rounded-md border bg-slate-50 px-2 py-1.5">
      <div className="text-[10px] text-muted-foreground">作業時間</div>
      <div className="mt-0.5 font-bold">
        {formatWorkMinutes(selectedBlock.actual_work_minutes)}
      </div>
    </div>
  </div>

  <div className="mt-3 flex justify-end">
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={() => {
        if (confirm("作業時間をクリアしますか？")) {
          void handleWorkTimeAction(selectedBlock, "clear")
        }
      }}
      disabled={!selectedBlock.actual_start_at && !selectedBlock.actual_end_at}
    >
      クリア
    </Button>
  </div>
</div>

    {/* 詳細情報：折りたたみ */}
<details className="mt-4 rounded-xl border bg-white">
  <summary className="cursor-pointer px-4 py-3 text-sm font-bold text-slate-700 hover:bg-slate-50">
    詳細情報を表示
  </summary>

  <div className="grid gap-3 border-t p-4 md:grid-cols-3">
    <Info
      label="得意先"
      value={selectedBlock.customer_name}
      compact
    />

    <Info
      label="印刷単位"
      value={formatPrintUnitSummary(selectedBlock)}
      compact
    />

    <Info
      label="版型"
      value={selectedBlock.plate_size}
      compact
    />

    <Info
      label="色数"
      value={`${selectedBlock.color_front ?? "-"}/${selectedBlock.color_back ?? "-"}`}
      compact
    />

    <Info
      label="色指定・備考"
      value={selectedBlock.color_note}
      compact
    />

    <Info
      label="通紙"
      value={selectedBlock.print_count?.toLocaleString("ja-JP")}
      compact
    />

    <Info
      label="特記"
      value={selectedBlock.block_note}
      compact
    />

    <Info
      label="印刷機"
      value={selectedBlock.machine_name}
      compact
    />

    <Info
      label="日付"
      value={selectedBlock.scheduled_date}
      compact
    />

    <Info
      label="順番"
      value={selectedBlock.sequence_no ? String(selectedBlock.sequence_no) : null}
      compact
    />

    <Info
      label="状態"
      value={getStatusLabel(selectedBlock.block_status)}
      compact
    />
  </div>
</details>

    <div className="mt-5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
      この画面は、割当済み案件の内容確認、作業時間の記録、「未割当に戻す」操作用です。
    </div>

    <div className="mt-6 flex justify-end gap-2">
      <Button type="button" variant="outline" onClick={() => setSelectedBlock(null)}>
        閉じる
      </Button>

      {selectedBlock.machine_id || selectedBlock.scheduled_date ? (
        <Button
          type="button"
          variant="destructive"
          onClick={() => handleUnassignBlock(selectedBlock)}
        >
          未割当に戻す
        </Button>
      ) : null}
    </div>
  </>
) : null}
          </DialogContent>
        </Dialog>
        {manualEditor && (
          <ManualPrintJobDialog editor={manualEditor} machines={data.machineRows} defaultDate={baseDate}
            onClose={() => setManualEditor(null)}
            onSaved={(result, date, unassigned) => {
              setManualEditor(null)
              setSelectedBlock(null)
              setSelectedUnassignedBlockIds(new Set())
              setSelectedAssignedBlockIds(new Set())
              setAllSearchQuery("")
              setAllSearchOpen(false)
              setQuery("")
              setHighlightedBlockId(result.block_id ?? null)
              if (unassigned) setUnassignedCollapsed(false)
              if (date) {
                setMachineFilter("all")
                setBaseDate(date.slice(0,10))
              }
              void loadData(date?.slice(0,10) ?? baseDate)
            }}
          />
        )}
      </div>

      <DragOverlay>
        {draggingBlock ? <DragOverlayCard
  block={draggingBlock}
  count={
    selectedUnassignedBlockIds.has(draggingBlock.block_id)
      ? selectedUnassignedCount
      : selectedAssignedBlockIds.has(draggingBlock.block_id)
        ? selectedAssignedCount
        : 1
  }
/> : null}
      </DragOverlay>
    </DndContext>
  )
}

function getWeekdayHeaderColor(weekday: string) {
  switch (weekday) {
    case "月":
      return "#f9e59d"
    case "火":
      return "#eea2e4"
    case "水":
      return "#b8d8aa"
    case "木":
      return "#f1b26d"
    case "金":
      return "#a8c2f3"
    case "土":
      return "#b4a6d5"
    case "日":
      return "#e59898"
    default:
      return "#f7f7f7"
  }
}

function updateBlockInCalendarData(
  current: WeeklyCalendarData,
  target: ScheduleBlockRow,
  patch: Partial<ScheduleBlockRow>,
  options?: { scope?: "block" | "print_item" },
): WeeklyCalendarData {
  const scope = options?.scope ?? "block"
  const isTarget = (b: ScheduleBlockRow) => {
    if (scope === "print_item") return b.print_item_id === target.print_item_id
    return b.block_id === target.block_id
  }

  const nextCells: Record<string, WeeklyCalendarCell> = {}

  for (const key of Object.keys(current.cells)) {
    nextCells[key] = {
      ...current.cells[key],
      blocks: current.cells[key].blocks.map((b) => (isTarget(b) ? { ...b, ...patch } : b)),
    }
  }

  const nextUnassignedBlocks = current.unassignedBlocks.map((b) =>
    isTarget(b) ? { ...b, ...patch } : b,
  )

  return { ...current, cells: nextCells, unassignedBlocks: nextUnassignedBlocks }
}

function swapBlockSequenceInCalendarData(
  current: WeeklyCalendarData,
  blockA: ScheduleBlockRow,
  blockB: ScheduleBlockRow,
  seqA: number,
  seqB: number,
): WeeklyCalendarData {
  const nextCells: Record<string, WeeklyCalendarCell> = {}

  for (const key of Object.keys(current.cells)) {
    const blocks = current.cells[key].blocks.map((b) => {
      if (b.block_id === blockA.block_id) return { ...b, sequence_no: seqB }
      if (b.block_id === blockB.block_id) return { ...b, sequence_no: seqA }
      return b
    })

    nextCells[key] = {
      ...current.cells[key],
      blocks: blocks.sort((a, b) => {
        const seqAValue = a.sequence_no ?? 9999
        const seqBValue = b.sequence_no ?? 9999
        if (seqAValue !== seqBValue) return seqAValue - seqBValue
        return a.unit_name.localeCompare(b.unit_name, "ja")
      }),
    }
  }

  return {
    ...current,
    cells: nextCells,
  }
}

function resequenceCellBlocksInCalendarData(
  current: WeeklyCalendarData,
  machineId: string,
  shiftCategory: "day" | "night",
  date: string,
  resequencedBlocks: ScheduleBlockRow[],
): WeeklyCalendarData {
  const key = makeCellKey(machineId, shiftCategory, date)

  const nextCells: Record<string, WeeklyCalendarCell> = {
    ...current.cells,
  }

  if (!nextCells[key]) {
    return current
  }

  nextCells[key] = {
    ...nextCells[key],
    blocks: resequencedBlocks,
  }

  return {
    ...current,
    cells: nextCells,
  }
}

function getNextSequenceNo(
  current: WeeklyCalendarData,
  machineId: string,
  shiftCategory: "day" | "night",
  date: string,
  movingBlockId?: string,
) {
  const key = makeCellKey(machineId, shiftCategory, date)
  const blocks = current.cells[key]?.blocks ?? []

  const maxSeq = blocks
    .filter((b) => b.block_id !== movingBlockId)
    .reduce((max, b) => Math.max(max, b.sequence_no ?? 0), 0)

  return maxSeq + 1
}

function moveBlockInCalendarData(
  current: WeeklyCalendarData,
  block: ScheduleBlockRow,
  target: {
    machineId: string | null
    date: string | null
    shiftCategory: "day" | "night" | null
    sequenceNo?: number | null
  },
): WeeklyCalendarData {
  const isUnassign = !target.machineId || !target.date || !target.shiftCategory

  const movedBlock: ScheduleBlockRow = {
    ...block,
    machine_id: target.machineId,
    scheduled_date: target.date,
    shift_category: target.shiftCategory,
    block_status: isUnassign ? "unassigned" : "assigned",
    unit_status: isUnassign ? "unassigned" : "assigned",
    sequence_no: isUnassign ? null : target.sequenceNo ?? block.sequence_no,
    machine_name: isUnassign ? null : block.machine_name,
    shift_label: target.shiftCategory === "day" ? "日勤" : target.shiftCategory === "night" ? "夜勤" : "",
    shift_sort_order: target.shiftCategory === "day" ? 1 : target.shiftCategory === "night" ? 2 : 99,
  }

  const nextCells: Record<string, WeeklyCalendarCell> = {}

  for (const key of Object.keys(current.cells)) {
    nextCells[key] = {
      ...current.cells[key],
      blocks: current.cells[key].blocks.filter((b) => b.block_id !== block.block_id),
    }
  }

  let nextUnassignedBlocks = current.unassignedBlocks.filter((b) => b.block_id !== block.block_id)

  if (isUnassign) {
    nextUnassignedBlocks = [movedBlock, ...nextUnassignedBlocks]
  } else {
    const key = makeCellKey(target.machineId!, target.shiftCategory!, target.date!)

    if (!nextCells[key]) {
      nextCells[key] = {
        machine_id: target.machineId!,
        shift_category: target.shiftCategory!,
        date: target.date!,
        blocks: [],
      }
    }

    const sortedBlocks = [...nextCells[key].blocks, movedBlock].sort((a, b) => {
      const seqA = a.sequence_no ?? 9999
      const seqB = b.sequence_no ?? 9999
      if (seqA !== seqB) return seqA - seqB
      return a.unit_name.localeCompare(b.unit_name, "ja")
    })

    nextCells[key] = {
      ...nextCells[key],
      blocks: sortedBlocks,
    }
  }

  return {
    ...current,
    cells: nextCells,
    unassignedBlocks: nextUnassignedBlocks,
  }
}

export function ScheduleCellHeader({
  gridClass = SCHEDULE_CELL_GRID,
  focused = false,
}: {
  gridClass?: string
  focused?: boolean
}) {
  return (
    <div
      className={`grid ${gridClass} border-b border-slate-400 bg-slate-100 ${
        focused ? "text-[11px]" : "text-[10px]"
      } font-medium`}
    >
      <div className="border-r border-slate-300 px-1 py-0.5 text-center">順</div>
      <div className="border-r border-slate-300 px-1 py-0.5">受注</div>
      <div className="border-r border-slate-300 px-1 py-0.5">品名</div>
      <div className="border-r border-slate-300 px-1 py-0.5 text-center">DTP</div>
      <div className="border-r border-slate-300 px-1 py-0.5 text-center">紙</div>
      <div className="border-r border-slate-300 px-1 py-0.5 text-center">下版</div>
      <div className="border-r border-slate-300 px-1 py-0.5 text-center">PP</div>
      <div className="border-r border-slate-300 px-1 py-0.5">部品</div>
      <div className="border-r border-slate-300 px-1 py-0.5">サイズ</div>
      <div className="border-r border-slate-300 px-1 py-0.5">色数</div>
      <div className="border-r border-slate-300 px-1 py-0.5">色指定</div>
      <div className="border-r border-slate-300 px-1 py-0.5 text-center">特色</div>
      <div className="border-r border-slate-300 px-1 py-0.5 text-right">通紙</div>
      <div className="border-r border-slate-300 px-1 py-0.5 text-right">MQ</div>
      <div className="border-r border-slate-300 px-1 py-0.5">特記</div>
      <div className="border-r border-slate-300 px-1 py-0.5">作業時間</div>
      <div className="border-r border-slate-300 px-1 py-0.5 text-center">刷了</div>
    </div>
  )
}

export function ScheduleCellItem({
  block,
  canMoveUp,
  canMoveDown,
  onMoveUp,
  onMoveDown,
  onClick,
  onToggleProgress,
  onSaveNote,
  onSaveMq,
  gridClass = SCHEDULE_CELL_GRID,
  focused = false,
  selected = false,
}: {
  block: ScheduleBlockRow
  canMoveUp?: boolean
  canMoveDown?: boolean
  onMoveUp?: () => void
  onMoveDown?: () => void
  onClick?: (event: React.MouseEvent<HTMLDivElement>) => void
  onToggleProgress?: (field: ProgressField, checked: boolean) => void
  onSaveNote?: (note: string) => void
  onSaveMq?: (value: string) => Promise<void>
  gridClass?: string
  focused?: boolean
  selected?: boolean
}) {
  const completed = !!block.printing_completed

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={(e) => {
        e.stopPropagation()
        onClick?.(e)
      }}
      onKeyDown={(e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.stopPropagation()
  }
}}
      className={`block w-full cursor-pointer border-b border-slate-300 text-left text-[11px] ${
  completed
    ? "bg-[#b7b7b7]"
    : selected
      ? "bg-blue-200 ring-2 ring-inset ring-blue-600"
      : block.manual_kind ? "bg-blue-50 hover:bg-blue-100" : "bg-white hover:bg-slate-50"
}`}
    >
      <div
        className={`grid ${gridClass} border-b border-slate-300 ${
  focused ? "text-[12px]" : "text-[11px]"
} ${
  completed
    ? "bg-[#b7b7b7] text-slate-700 [&>*]:bg-[#b7b7b7]"
    : selected
      ? "bg-blue-200 text-slate-950 [&>*]:bg-blue-200"
      : block.manual_kind ? "bg-blue-50 text-blue-950" : "bg-white text-slate-900"
}`}
      >
        <OrderMoveCell
          canMoveUp={!!canMoveUp}
          canMoveDown={!!canMoveDown}
          onMoveUp={onMoveUp}
          onMoveDown={onMoveDown}
        />

        <Cell className="min-w-0 overflow-hidden font-medium" title={block.manual_kind ? (block.manual_linked_order_number || "手動案件") : (block.order_number ?? undefined)}>
          <span className={`block w-full min-w-0 whitespace-normal break-all leading-tight ${block.manual_kind ? "font-bold text-blue-700" : ""}`}>
            {block.manual_kind ? block.manual_linked_order_number || "手動" : block.order_number ?? "-"}
          </span>
        </Cell>

        <Cell title={block.product_name ?? ""} className="truncate">
          {block.product_name ?? "-"}
        </Cell>

        <CheckCell
          checked={!!block.dtp_completed}
          completed={completed}
          onToggle={() =>
            onToggleProgress?.("dtp_completed", !block.dtp_completed)
          }
        />

        <CheckCell
          checked={!!block.paper_stacked}
          completed={completed}
          onToggle={() =>
            onToggleProgress?.("paper_stacked", !block.paper_stacked)
          }
        />

        <CheckCell
          checked={!!block.plate_completed}
          completed={completed}
          onToggle={() =>
            onToggleProgress?.("plate_completed", !block.plate_completed)
          }
        />

        <CheckCell
          checked={!!block.pp_processed}
          completed={completed}
          onToggle={() =>
            onToggleProgress?.("pp_processed", !block.pp_processed)
          }
        />

        <Cell className="truncate" title={block.unit_name}>
          {block.unit_name}
        </Cell>

        <Cell>{block.plate_size ?? "-"}</Cell>

        <Cell>{formatColorCount(block)}</Cell>

        <Cell title={formatSpecialColor(block)} className="truncate">
          {formatSpecialColor(block)}
        </Cell>

        <CheckCell
          checked={!!block.has_special_color}
          completed={completed}
          onToggle={() =>
            onToggleProgress?.("has_special_color", !block.has_special_color)
          }
        />

        <Cell className="justify-end text-right">
          {compactNumber(block.print_count)}
        </Cell>

        {block.mq_is_first && block.mq_key && (!block.manual_kind || block.manual_mq_enabled) ? (
          <MqCell
            mqKey={block.mq_key}
            amount={block.mq_amount ?? null}
            origin={block.mq_origin ?? "missing"}
            onSave={(value) => onSaveMq ? onSaveMq(value) : Promise.resolve()}
          />
        ) : (
          <div className="border-r border-slate-300 bg-slate-50" />
        )}

        <NoteCell value={block.block_note} onSave={(value) => onSaveNote?.(value)} />

        <Cell
  className={
    completed
      ? "bg-[#b7b7b7] text-slate-600"
      : "bg-slate-50 text-slate-700"
  }
>
  {block.manual_kind && block.actual_work_minutes == null && block.manual_estimated_minutes ? "予定"+block.manual_estimated_minutes+"分" : formatWorkMinutes(block.actual_work_minutes)}
</Cell>

        <CheckCell
          checked={!!block.printing_completed}
          completed={completed}
          onToggle={() =>
            onToggleProgress?.(
              "printing_completed",
              !block.printing_completed,
            )
          }
        />
      </div>
    </div>
  )
}

function OrderMoveCell({
  canMoveUp,
  canMoveDown,
  onMoveUp,
  onMoveDown,
}: {
  canMoveUp: boolean
  canMoveDown: boolean
  onMoveUp?: () => void
  onMoveDown?: () => void
}) {
  return (
    <div className="flex items-center justify-center gap-0.5 border-r border-slate-300 px-0.5 py-0.5">
      <button
        type="button"
        disabled={!canMoveUp}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation()
          onMoveUp?.()
        }}
        className={`h-4 w-4 border text-[10px] leading-none ${
          canMoveUp
            ? "border-slate-400 bg-white hover:bg-slate-100"
            : "border-slate-200 bg-slate-50 text-slate-300"
        }`}
      >
        ↑
      </button>
      <button
        type="button"
        disabled={!canMoveDown}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation()
          onMoveDown?.()
        }}
        className={`h-4 w-4 border text-[10px] leading-none ${
          canMoveDown
            ? "border-slate-400 bg-white hover:bg-slate-100"
            : "border-slate-200 bg-slate-50 text-slate-300"
        }`}
      >
        ↓
      </button>
    </div>
  )
}

function DraggableBlock({
  block,
  source,
  selected = false,
  onSelect,
  children,
}: {
  block: ScheduleBlockRow
  source: DragBlockSource
  selected?: boolean
  onSelect?: () => void
  children: React.ReactNode
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: `${source}:${block.block_id}`,
    data: {
      type: "schedule-block",
      source,
      block,
    } satisfies DragBlockData,
  })

  const style: React.CSSProperties = {
    transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined,
    opacity: isDragging ? 0.35 : 1,
    zIndex: isDragging ? 50 : undefined,
  }

  return (
    <div
      ref={setNodeRef}
      data-search-block-id={block.block_id}
      style={style}
      {...listeners}
      {...attributes}
      onClick={(e) => {
        e.stopPropagation()
        onSelect?.()
      }}
      className={`cursor-grab active:cursor-grabbing ${selected ? "bg-blue-50 ring-2 ring-blue-400" : ""}`}
    >
      {children}
    </div>
  )
}

// 案件ごとの特記ではなく、印刷機×日付×日勤/夜勤ごとの備考
function ScheduleCellMemo({
  machineId,
  date,
  shiftCategory,
  value,
  enabled,
}: {
  machineId: string
  date: string
  shiftCategory: "day" | "night"
  value: string
  enabled: boolean
}) {
  const [text, setText] = React.useState(value)
  const [saved, setSaved] = React.useState(value)
  const [saving, setSaving] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const textareaRef = React.useRef<HTMLTextAreaElement | null>(null)

  // 初回表示・再読み込み・入力中のいずれも、全行が見える高さにする
  const resizeMemo = React.useCallback(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = "auto"
    el.style.height = `${Math.max(28, el.scrollHeight)}px`
  }, [])

  React.useLayoutEffect(() => {
    resizeMemo()
  }, [text, resizeMemo])

  // 印刷機フィルタ等で列幅が変わると改行数が変化するため、幅変更にも追従
  React.useEffect(() => {
    const container = textareaRef.current?.parentElement
    if (!container || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(() => resizeMemo())
    observer.observe(container)
    return () => observer.disconnect()
  }, [resizeMemo])

  React.useEffect(() => {
    setText(value)
    setSaved(value)
    setError(null)
  }, [value, machineId, date, shiftCategory])

  const save = async () => {
    if (!enabled || saving || text === saved) return
    setSaving(true)
    setError(null)
    try {
      const res = await fetch("/api/schedule/cell-memo", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ machineId, date, shiftCategory, memo: text }),
      })
      const result = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(result.error ?? "備考を保存できませんでした")
      setSaved(text)
    } catch (e) {
      setError(e instanceof Error ? e.message : "備考を保存できませんでした")
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className="flex min-h-[32px] items-start border-t border-slate-300 bg-slate-50 text-[11px]"
      onClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <label className="w-[58px] shrink-0 border-r border-slate-300 px-2 py-2 font-bold text-slate-700">
        備考
      </label>
      <div className="min-w-0 flex-1 px-1 py-1">
        <textarea
          ref={textareaRef}
          aria-label={date + " " + shiftCategory + " のセル備考"}
          value={text}
          disabled={!enabled}
          placeholder={enabled ? "自由に入力" : "ERPのメニューから開くと編集できます"}
          rows={1}
          maxLength={2000}
          onChange={(event) => setText(event.target.value)}
          onBlur={() => void save()}
          onKeyDown={(event) => event.stopPropagation()}
          className="block min-h-[28px] w-full resize-none overflow-hidden rounded border border-slate-200 bg-white px-2 py-1 leading-4 outline-none focus:border-blue-400"
        />
        {error ? <p className="mt-1 text-red-600">{error}（再度フォーカスを外すと再保存できます）</p> : null}
        {saving ? <p className="mt-1 text-slate-500">保存中…</p> : null}
        {!enabled ? <p className="mt-1 text-slate-500">備考の編集にはERPでのログインが必要です</p> : null}
      </div>
    </div>
  )
}

function DroppableScheduleCell({
  machineId,
  date,
  shiftCategory,
  active,
  minHeight = SCHEDULE_CELL_MIN_HEIGHT,
  onClick,
  children,
}: {
  machineId: string
  date: string
  shiftCategory: "day" | "night"
  active: boolean
  minHeight?: number
  onClick: () => void
  children: React.ReactNode
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: `cell:${machineId}:${shiftCategory}:${date}`,
    data: {
      type: "schedule-cell",
      machineId,
      date,
      shiftCategory,
    } satisfies ScheduleCellDropData,
  })

  return (
    <div
      ref={setNodeRef}
      onClick={onClick}
      className={`relative ${
  active ? "cursor-copy" : ""
}`}
style={{ minHeight }}
    >
      {children}

      {active && !isOver ? (
        <div className="pointer-events-none absolute inset-0 z-10 ring-1 ring-inset ring-blue-200" />
      ) : null}

      {isOver ? (
        <div className="pointer-events-none absolute inset-0 z-20 bg-blue-300/20 ring-4 ring-inset ring-blue-500" />
      ) : null}
    </div>
  )
}

function DroppableUnassignedArea({
  active,
  children,
}: {
  active: boolean
  children: React.ReactNode
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: "unassigned-area",
    data: {
      type: "unassigned-area",
    } satisfies UnassignedDropData,
  })

  return (
    <div
      ref={setNodeRef}
      className={`h-full min-h-0 overflow-hidden ${
  active ? "ring-2 ring-blue-300" : ""
} ${isOver ? "bg-blue-50 ring-4 ring-blue-400" : ""}`}
    >
      {children}
    </div>
  )
}

function DragOverlayCard({ block, count = 1 }: { block: ScheduleBlockRow; count?: number }) {
  return (
    <div className="w-[420px] rotate-1 border border-blue-400 bg-white shadow-2xl">
      {count > 1 ? (
        <div className="border-b border-blue-200 bg-blue-50 px-2 py-1 text-xs font-bold text-blue-900">
          {count}件をまとめて移動
        </div>
      ) : null}
      {block.machine_id || block.scheduled_date ? (
        <div className="p-2 text-[11px]">
          <div className="font-bold">{block.manual_kind ? (block.manual_linked_order_number ? "手動 "+block.manual_linked_order_number : "手動") : block.order_number ?? "-"}</div>
          <div className="mt-1 truncate">{block.product_name ?? "-"}</div>
          <div className="mt-1 text-slate-600">{block.unit_name} / {compactNumber(block.print_count)}通紙</div>
        </div>
      ) : (
        <UnassignedBlockCard item={block} />
      )}
    </div>
  )
}

function UnassignedBlockCard({
  item,
  selected,
  onCancel,
}: {
  item: ScheduleBlockRow
  selected?: boolean
  onCancel?: () => void
}) {
  return (
    <div
      className={`border-b text-[12px] leading-tight transition-colors ${
        selected
          ? "border-blue-400 bg-blue-50 ring-2 ring-inset ring-blue-400"
          : item.manual_kind ? "border-blue-300 bg-blue-50 hover:bg-blue-100" : "border-slate-400 bg-white hover:bg-slate-50"
      }`}
    >
      <div className="grid grid-cols-[58px_1fr_42px] border-b border-slate-300">
        <div className="border-r border-slate-300 px-2 py-1 text-slate-700">
          品名
        </div>

        <div
          className="truncate px-2 py-1 font-bold"
          title={item.product_name ?? ""}
        >
          {item.product_name ?? "-"}
        </div>

        <button
          type="button"
          className="border-l border-slate-300 px-1 py-1 text-[11px] text-red-600 hover:bg-red-50"
          onClick={(e) => {
            e.stopPropagation()
            onCancel?.()
          }}
          title={item.manual_kind ? "手動案件の編集・取消" : "未割当リストから削除"}
        >
          {item.manual_kind ? "編集" : "削除"}
        </button>
      </div>

      <div className="grid grid-cols-[58px_1fr_58px_1fr] border-b border-slate-300">
        <div className="border-r border-slate-300 px-2 py-1 text-slate-700">受注</div>
        <div className="border-r border-slate-300 px-2 py-1">{item.manual_kind ? <span className="font-bold text-blue-700 break-all">{item.manual_linked_order_number || "手動"}</span> : item.order_number ?? "-"}</div>
        <div className="border-r border-slate-300 px-2 py-1 text-slate-700">部品</div>
        <div className="px-2 py-1">{item.unit_name ?? "-"}</div>
      </div>

      <div className="grid grid-cols-[58px_1fr_58px_1fr] border-b border-slate-300">
        <div className="border-r border-slate-300 px-2 py-1 text-slate-700">色数</div>
        <div className="border-r border-slate-300 px-2 py-1">{formatColorCount(item)}</div>
        <div className="border-r border-slate-300 px-2 py-1 text-slate-700">色指定</div>
        <div className="truncate px-2 py-1" title={item.color_note ?? ""}>
          {formatSpecialColor(item)}
        </div>
      </div>

      <div className="grid grid-cols-[58px_1fr_58px_68px_58px_64px]">
  <div className="border-r border-slate-300 px-2 py-1 text-slate-700">
    版型
  </div>

  <div className="border-r border-slate-300 px-2 py-1">
    {item.plate_size ?? "-"}
  </div>

  <div className="border-r border-slate-300 px-2 py-1 text-slate-700">
    通紙
  </div>

  <div className="border-r border-slate-300 px-2 py-1 text-right">
    {compactNumber(item.print_count)}
  </div>

  <div className="border-r border-slate-300 px-2 py-1 text-slate-700">
    納品
  </div>

  <div className="px-2 py-1 text-right font-medium">
    {formatMonthDay(item.legacy_delivery_date)}
  </div>
</div>
    </div>
  )
}

function Cell({
  children,
  className = "",
  title,
}: {
  children: React.ReactNode
  className?: string
  title?: string
}) {
  return (
    <div title={title} className={`flex items-center border-r border-slate-300 px-1 py-0.5 ${className}`}>
      {children}
    </div>
  )
}

// MQ欄は数字のみ入力可能。入力中のドラッグ・行選択を抑制する。
function MqCell({
  mqKey,
  amount,
  origin,
  onSave,
}: {
  mqKey: string
  amount: number | null
  origin: "source" | "manual" | "missing" | "not_first"
  onSave: (value: string) => Promise<void>
}) {
  const committed = amount == null ? "" : String(amount)
  const [text, setText] = React.useState(committed)
  const [saving, setSaving] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  React.useEffect(() => {
    setText(committed)
    setError(null)
  }, [mqKey, committed])

  const save = async () => {
    if (saving || text === committed) return
    if (text && !/^\d{1,12}$/.test(text)) {
      setError("0以上の整数を入力してください")
      return
    }
    setSaving(true)
    setError(null)
    try {
      await onSave(text)
    } catch (e) {
      setError(e instanceof Error ? e.message : "MQの保存に失敗しました")
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className="min-w-0 border-r border-slate-300 px-1 py-0.5"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <input
        type="text"
        inputMode="numeric"
        aria-label="MQ金額"
        title={origin === "source" ? "基幹から取得／変更すると手入力優先" : origin === "manual" ? "手入力MQ" : "MQ未設定"}
        value={text}
        disabled={saving}
        placeholder="MQ入力"
        maxLength={12}
        onChange={(e) => {
          if (/^\d{0,12}$/.test(e.target.value)) setText(e.target.value)
        }}
        onBlur={() => void save()}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === "Enter") e.currentTarget.blur()
          if (e.key === "Escape") {
            setText(committed)
            e.currentTarget.blur()
          }
        }}
        className="h-6 w-full rounded border border-slate-300 bg-white px-1 text-right text-[11px] tabular-nums focus:border-blue-500 focus:outline-none disabled:opacity-60"
      />
      {error ? <p role="alert" className="mt-0.5 text-[10px] text-red-600">{error}</p> : null}
    </div>
  )
}

function NoteCell({
  value,
  onSave,
}: {
  value?: string | null
  onSave?: (value: string) => void
}) {
  const [editing, setEditing] = React.useState(false)
  const [text, setText] = React.useState(value ?? "")

  React.useEffect(() => {
    setText(value ?? "")
  }, [value])

  const save = () => {
    setEditing(false)
    onSave?.(text)
  }

  if (editing) {
    return (
      <div className="border-r border-slate-300 bg-white px-1 py-0.5">
        <input
          autoFocus
          value={text}
          onPointerDown={(e) => e.stopPropagation()}
          onChange={(e) => setText(e.target.value)}
          onBlur={save}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            e.stopPropagation()
            if (e.key === "Enter") save()
            if (e.key === "Escape") {
              setText(value ?? "")
              setEditing(false)
            }
          }}
          className="h-5 w-full border border-slate-300 px-1 text-[11px] outline-none"
        />
      </div>
    )
  }

  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation()
        setEditing(true)
      }}
      className="flex items-center border-r border-slate-300 bg-slate-50 px-1 py-0.5 text-slate-700"
      title={value ?? ""}
    >
      <span className="truncate">{value || "-"}</span>
    </div>
  )
}

function CheckCell({
  checked,
  completed,
  onToggle,
}: {
  checked: boolean
  completed?: boolean
  onToggle?: () => void
}) {
  return (
    <div
      className={`flex items-center justify-center border-r border-slate-300 px-1 py-0.5 ${
        completed ? "bg-[#b7b7b7]" : ""
      }`}
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={onToggle}
        onClick={(e) => e.stopPropagation()}
        className={`h-4 w-4 ${
          completed ? "opacity-60 accent-slate-500" : "accent-slate-900"
        }`}
      />
    </div>
  )
}


function formatPrintUnitSummary(block: ScheduleBlockRow) {
  const partName = block.part_name?.trim() || null
  const unitName = block.unit_name?.trim() || null
  const pressCount = Number.isFinite(block.press_count) ? block.press_count : null

  const unitNo = unitName?.match(/-(\d+)$/)?.[1] ?? null

  if (partName && pressCount && unitNo) {
    return `${partName}　${pressCount}台中 ${unitNo}台目`
  }

  if (unitName && partName && pressCount) {
    return `${unitName}（${partName}／全${pressCount}台）`
  }

  if (unitName && partName) {
    return `${unitName}（${partName}）`
  }

  return unitName || partName || null
}

function getSafeOrderNumber(block: ScheduleBlockRow) {
  if (block.manual_kind) return block.manual_linked_order_number ? block.manual_linked_order_number + "（手動案件）" : "手動案件（番号なし）"
  const value = block.order_number?.trim()

  // まれにAPI側の取得結果で order_number にヘッダー文字列が混入した場合、
  // 画面上で「印刷機」などを受注番号として表示しないための保険です。
  if (!value || ["印刷機", "日勤", "夜勤"].includes(value)) return null

  return value
}

function Info({
  label,
  value,
  compact = false,
  strong = false,
}: {
  label: string
  value?: string | null
  compact?: boolean
  strong?: boolean
}) {
  return (
    <div
      className={`rounded-lg border bg-white ${
        compact ? "px-2.5 py-2" : "p-3"
      }`}
    >
      <div className="text-[11px] leading-tight text-muted-foreground">
        {label}
      </div>
      <div
        className={`mt-0.5 break-words leading-snug ${
          strong ? "text-sm font-bold" : "text-sm font-semibold"
        }`}
      >
        {value || "-"}
      </div>
    </div>
  )
}
