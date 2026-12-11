import { NextRequest, NextResponse } from "next/server"
import { requireScheduleApiSession } from "@/lib/schedule/require-api-session"

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// The database RPC checks the ERP session again, restricts manual items,
// validates fields, and commits all related records atomically.
export async function POST(request: NextRequest) {
  const auth = await requireScheduleApiSession(request)
  if (!auth.ok) return auth.response
  const reply = (body: object, status = 200) =>
    NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } })
  const raw = await request.text()
  if (raw.length > 12000) return reply({ success: false, error: "入力内容が長すぎます" }, 413)
  let parsed: unknown
  try { parsed = JSON.parse(raw) } catch {
    return reply({ success: false, error: "入力形式が不正です" }, 400)
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return reply({ success: false, error: "入力形式が不正です" }, 400)
  }
  const { action, itemId, expectedUpdatedAt, payload } = parsed as Record<string, unknown>
  if (typeof action !== "string" || !["create", "edit", "cancel", "link"].includes(action) ||
      typeof itemId !== "string" || !uuid.test(itemId) ||
      !payload || typeof payload !== "object" || Array.isArray(payload) ||
      (action !== "create" && (typeof expectedUpdatedAt !== "string" ||
        expectedUpdatedAt.length > 64 || !Number.isFinite(Date.parse(expectedUpdatedAt))))) {
    return reply({ success: false, error: "入力項目が不正です" }, 400)
  }
  try {
    const { data, error } = await auth.session.client.rpc("manage_manual_print_job", {
      p_action: action, p_item_id: itemId,
      p_expected_updated_at: action === "create" ? null : expectedUpdatedAt,
      p_payload: payload,
    })
    if (error) {
      if (error.code === "42501") return reply({ success: false, error: "ERP認証または権限を確認してください" }, 403)
      if (error.code === "40001") return reply({ success: false, error: "他の担当者が変更しました。表示を更新してください" }, 409)
      if (error.code === "22023") return reply({ success: false, error: error.message }, 400)
      if (["22003","22P02","22007","22008","23514"].includes(error.code ?? "")) {
        return reply({ success: false, error: "入力した数値・日付を確認してください" }, 400)
      }
      if (error.code === "PGRST202" || error.code === "42883") {
        return reply({ success: false, error: "手動案件登録はまだ利用できません" }, 503)
      }
      console.error("manual print job RPC failed", error.code)
      return reply({ success: false, error: "手動案件の保存に失敗しました" }, 500)
    }
    return reply({ success: true, data })
  } catch {
    return reply({ success: false, error: "手動案件の保存に失敗しました" }, 500)
  }
}
