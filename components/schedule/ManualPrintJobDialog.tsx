"use client"

import * as React from "react"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import type { MachineRow, ScheduleBlockRow } from "./WeeklyScheduleBoard"

export type ManualJobEditor = { mode: "create" | "edit" | "link"; block?: ScheduleBlockRow }
type Props = {
  editor: ManualJobEditor
  machines: MachineRow[]
  defaultDate: string
  onClose: () => void
  onSaved: (result: { item_id: string; block_id?: string }, date: string | null, unassigned: boolean) => void
}
const kinds = ["色校","束見本","試し刷り","サンプル制作","社内作業","片面印刷","刷り込み","その他"]
type OrderCandidate = { id: string; name: string; customer: string }
const fieldClass = "w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
function Field({ label, required = false, children }: { label: string; required?: boolean; children: React.ReactNode }) {
  return <label className="grid gap-1 text-sm font-medium"><span>{label}{required && <span className="ml-1 font-semibold text-red-600">（必須）</span>}</span>{children}</label>
}
function numberOrNull(value: string, min: number, max: number) {
  if (!value.trim()) return null
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value)<min || Number(value)>max) {
    throw new Error("数値の入力範囲を確認してください")
  }
  return Number(value)
}

export default function ManualPrintJobDialog({ editor, machines, defaultDate, onClose, onSaved }: Props) {
  const { mode, block } = editor
  // Retain the ID across request retries so a response loss cannot create duplicate jobs.
  const [requestId] = React.useState(() => block?.print_item_id ?? crypto.randomUUID())
  const [kind, setKind] = React.useState(block?.manual_kind ?? "色校")
  const [name, setName] = React.useState(block?.product_name ?? "")
  const [customer, setCustomer] = React.useState(block?.customer_name ?? "")
  const [requester, setRequester] = React.useState(block?.manual_requester ?? "")
  const [size, setSize] = React.useState(block?.plate_size ?? "")
  const [front, setFront] = React.useState(block?.color_front?.toString() ?? "")
  const [back, setBack] = React.useState(block?.color_back?.toString() ?? "")
  const [count, setCount] = React.useState(block?.print_count?.toString() ?? "")
  const [minutes, setMinutes] = React.useState(block?.manual_estimated_minutes?.toString() ?? "")
  const [note, setNote] = React.useState(block?.block_note ?? block?.print_item_note ?? "")
  const [paid, setPaid] = React.useState(block?.manual_mq_enabled ?? false)
  const [linkedOrder, setLinkedOrder] = React.useState(block?.manual_linked_order_number ?? "")
  const [side, setSide] = React.useState(block?.manual_side ?? "")
  const [verifiedOrder, setVerifiedOrder] = React.useState(block?.manual_linked_order_number ?? "")
  const [lookupBusy, setLookupBusy] = React.useState(false)
  const lookupRef = React.useRef(false)
  const [candidates, setCandidates] = React.useState<OrderCandidate[]>([])
  const [lookupMessage, setLookupMessage] = React.useState("")
  function changeOrder(value: string) {
    setLinkedOrder(value)
    setVerifiedOrder("")
    setCandidates([])
    setLookupMessage("")
    if (value.trim()) setPaid(false)
  }
  function chooseOrder(order: string, candidate: OrderCandidate) {
    setName(candidate.name.slice(0,200))
    setCustomer(candidate.customer.slice(0,120))
    setVerifiedOrder(order)
    setCandidates([])
    setPaid(false)
    setLookupMessage(candidate.customer ? "受注情報を取得しました。" : "品名を取得しました。得意先は必要に応じて入力してください。")
  }
  async function lookupOrder() {
    if (lookupRef.current || busyRef.current) return
    const order = linkedOrder.trim()
    if (!/^\d{1,20}$/.test(order)) { setLookupMessage("受注番号は数字1～20桁で入力してください"); return }
    lookupRef.current=true
    setLookupBusy(true)
    setVerifiedOrder("")
    setCandidates([])
    setLookupMessage("")
    try {
      const res = await fetch("/api/schedule/manual-jobs?order="+encodeURIComponent(order),{cache:"no-store"})
      const result = await res.json()
      if (!res.ok || result.order !== order || !Array.isArray(result.candidates) || !result.candidates.length)
        throw new Error(result.error ?? "受注情報の取得に失敗しました")
      if (result.candidates.length === 1) chooseOrder(order,result.candidates[0])
      else {setCandidates(result.candidates);setLookupMessage("同じ受注番号に複数の案件があります。対象を選択してください。")}
    } catch(e) {setLookupMessage(e instanceof Error ? e.message : "受注情報の取得に失敗しました")}
    finally {lookupRef.current=false;setLookupBusy(false)}
  }
  const [destination, setDestination] = React.useState("")
  const [date, setDate] = React.useState(defaultDate)
  const [busy, setBusy] = React.useState(false)
  const busyRef = React.useRef(false)
  const [error, setError] = React.useState("")
  const target = machines.find(m => destination === m.machine_id + ":" + m.shift_category)
  const locked = !!(block?.printing_completed || block?.actual_start_at || block?.actual_end_at ||
    (block?.actual_work_minutes ?? 0)>0 || block?.block_status==="completed")

  async function save(action: "create" | "edit" | "cancel" | "link") {
    if (busyRef.current || lookupRef.current) return
    setError("")
    try {
      let payload: Record<string, unknown> = {}
      if (action === "cancel") {
        if (!window.confirm("この手動案件を取り消しますか？ 作業予定から非表示になります。")) return
      } else if (action === "link") {
        if (!/^\d{1,20}$/.test(linkedOrder.trim())) throw new Error("関連受注番号を入力してください")
        if (!window.confirm("この作業のMQが正式受注側に含まれることを確認しましたか？ 手動案件のMQは集計対象外になります。")) return
        payload = { linked_order: linkedOrder.trim() }
      } else {
        if (!name.trim() || !kinds.includes(kind)) throw new Error("作業区分と品名を入力してください")
        if (kind==="片面印刷" && !["front","back"].includes(side)) throw new Error("印刷面を指定してください")
        if (linkedOrder.trim() && verifiedOrder!==linkedOrder.trim()) throw new Error("受注情報を取得し、対象案件を確認してください")
        payload = {kind, name: name.trim(), customer, requester, size, note, side:kind==="片面印刷"?side:null,
          front: numberOrNull(front,0,20), back: numberOrNull(back,0,20),
          count: numberOrNull(count,1,100000000), minutes: numberOrNull(minutes,1,10080),
          paid: paid && !linkedOrder.trim(), linked_order: linkedOrder.trim() || null}
        if (action === "create") {
          if (destination && (!target || !date)) throw new Error("印刷機と予定日を指定してください")
          Object.assign(payload, {machine_id: target?.machine_id ?? null, date: target ? date : null, shift: target?.shift_category ?? null})
        }
      }
      busyRef.current=true
      setBusy(true)
      const response = await fetch("/api/schedule/manual-jobs", {
        method:"POST", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({action,itemId:requestId,expectedUpdatedAt:block?.print_item_updated_at,payload}),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok || !body.success) throw new Error(body.error ?? "保存に失敗しました")
      onSaved(body.data, action==="create" ? (target ? date : null) : block?.scheduled_date ?? null,
        action==="create" ? !target : !block?.machine_id)
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存に失敗しました")
    } finally {
      busyRef.current=false
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !busyRef.current) onClose() }}>
      <DialogContent className="z-[110] max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{mode==="create" ? "手動案件登録" : mode==="link" ? "正式受注との関連付け" : "手動案件の編集"}</DialogTitle>
          <DialogDescription>受注番号のない作業や正式受注の追加工程を管理します。基幹の受注データは変更しません。</DialogDescription>
        </DialogHeader>
        <form className="grid gap-3" onSubmit={e => {e.preventDefault(); void save(mode)}}>
          {mode==="link" ? <>
            <p className="text-sm font-semibold">{block?.product_name}</p>
            <Field label="関連受注番号" required><Input value={linkedOrder} onChange={e=>setLinkedOrder(e.target.value)} maxLength={20} inputMode="numeric" required disabled={busy}/></Field>
            <p className="rounded border bg-slate-50 p-3 text-sm">この作業のMQが正式受注に含まれる場合に関連付けてください。作業履歴は残り、手動案件のMQは集計対象外になります。</p>
          </> : <>
            <fieldset disabled={busy || locked || lookupBusy} className="grid gap-3">
              <div className="grid gap-2">
                <Field label="受注番号（任意）"><div className="flex gap-2"><Input value={linkedOrder} onChange={e=>changeOrder(e.target.value)} maxLength={20} inputMode="numeric" placeholder="受注番号を入力" onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();void lookupOrder()}}}/><Button type="button" variant="outline" disabled={lookupBusy || !linkedOrder.trim()} onClick={()=>void lookupOrder()}>{lookupBusy?"検索中…":"受注情報取得"}</Button></div></Field>
                {lookupMessage && <p role="status" className="text-xs text-slate-700">{lookupMessage}</p>}
                {candidates.map(c=><Button key={c.id} type="button" variant="outline" className="h-auto justify-start whitespace-normal text-left" onClick={()=>chooseOrder(linkedOrder.trim(),c)}>{c.name || "品名なし"} ／ {c.customer || "得意先未確認"}</Button>)}
                {linkedOrder.trim() && <p className="text-xs text-blue-700">受注番号付きの追加工程はMQ集計対象外です。</p>}
              </div>
              <div className="grid gap-3 sm:grid-cols-[1fr_2fr]">
                <Field label="作業区分" required><select required className={fieldClass} value={kind} onChange={e=>setKind(e.target.value)}>{kinds.map(k=><option key={k}>{k}</option>)}</select></Field>
                <Field label="品名・作業名" required><Input value={name} onChange={e=>setName(e.target.value)} maxLength={200} required placeholder="例：会社案内 色校"/></Field>
              </div>
              {kind==="片面印刷" && <Field label="印刷面" required><select required className={fieldClass} value={side} onChange={e=>setSide(e.target.value)}><option value="">選択してください</option><option value="front">表面</option><option value="back">裏面</option></select></Field>}
              <div className="grid grid-cols-2 gap-3">
                <Field label="得意先"><Input value={customer} onChange={e=>setCustomer(e.target.value)} maxLength={120}/></Field>
                <Field label="依頼者"><Input value={requester} onChange={e=>setRequester(e.target.value)} maxLength={100}/></Field>
              </div>
              {mode==="create" ? <div className="grid gap-3 sm:grid-cols-2">
                <Field label="印刷機・勤務区分"><select className={fieldClass} value={destination} onChange={e=>setDestination(e.target.value)}>
                  <option value="">未割当</option>
                  {machines.map(m=><option key={m.machine_id+":"+m.shift_category} value={m.machine_id+":"+m.shift_category}>{m.machine_name} {m.shift_label}</option>)}
                </select></Field>
                <Field label="作業予定日" required={!!destination}><Input type="date" value={date} onChange={e=>setDate(e.target.value)} required={!!destination} disabled={!destination}/></Field>
              </div> : <p className="text-xs text-slate-600">日付・機種の変更は、従来どおり予定表のドラッグ操作で行います。</p>}
              <div className="grid grid-cols-2 gap-3">
                <Field label="用紙・サイズ"><Input value={size} onChange={e=>setSize(e.target.value)} maxLength={100} placeholder="例：A3"/></Field>
                <Field label="印刷枚数"><Input type="number" min={1} max={100000000} step={1} value={count} onChange={e=>setCount(e.target.value)}/></Field>
                <Field label="表色数"><Input type="number" min={0} max={20} step={1} value={front} onChange={e=>setFront(e.target.value)}/></Field>
                <Field label="裏色数"><Input type="number" min={0} max={20} step={1} value={back} onChange={e=>setBack(e.target.value)}/></Field>
                <Field label="作業予定時間（分）"><Input type="number" min={1} max={10080} step={1} value={minutes} onChange={e=>setMinutes(e.target.value)}/></Field>
              </div>
              <Field label="特記事項"><textarea className={fieldClass} rows={3} value={note} onChange={e=>setNote(e.target.value)} maxLength={1000}/></Field>
              <label className="flex items-center gap-2 rounded border bg-slate-50 p-3 text-sm">
                <input type="checkbox" checked={paid && !linkedOrder} disabled={!!linkedOrder} onChange={e=>setPaid(e.target.checked)}/>
                有償作業としてMQを手入力・集計する
              </label>
              <p className="text-xs text-slate-600">{linkedOrder ? "関連受注："+linkedOrder+"（MQ集計対象外）" : "初期設定はMQ集計対象外です。有償を選んだ場合のみ、割当後のMQ欄で金額を入力できます。"}</p>
            </fieldset>
          </>}
          {error && <p role="alert" className="rounded bg-red-50 p-2 text-sm text-red-700">{error}</p>}
          <div className="flex flex-wrap items-center justify-end gap-2">
            {mode==="edit" && !locked && <Button type="button" variant="destructive" disabled={busy} className="mr-auto" onClick={()=>void save("cancel")}>案件取消</Button>}
            <Button type="button" variant="outline" disabled={busy} onClick={onClose}>閉じる</Button>
            <Button type="submit" disabled={busy || lookupBusy || (mode==="edit" && locked)}>{busy ? "保存中…" : mode==="create" ? "登録する" : mode==="link" ? "関連付ける" : "保存する"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
