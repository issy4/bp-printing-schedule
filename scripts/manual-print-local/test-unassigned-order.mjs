import assert from "node:assert/strict"
import { sortUnassignedManualFirst } from "../../lib/schedule/sort-unassigned.ts"
const normalA = {block_id:"normal-a",manual_kind:null}
const normalB = {block_id:"normal-b"}
const older = {block_id:"z-old",manual_kind:"色校",print_item_created_at:"2026-12-11T01:00:00Z"}
const newer = {block_id:"a-new",manual_kind:"束見本",print_item_created_at:"2026-12-11T02:00:00Z"}
const newest = {block_id:"m-newest",manual_kind:"色校",print_item_created_at:"2026-12-11T03:00:00Z"}
const original = [normalA,older,normalB,newer]
assert.deepEqual(sortUnassignedManualFirst(original),[newer,older,normalA,normalB])
assert.deepEqual(original,[normalA,older,normalB,newer])
assert.deepEqual(sortUnassignedManualFirst([normalB,normalA]),[normalB,normalA])
assert.deepEqual(sortUnassignedManualFirst([...original,newest]),[newest,newer,older,normalA,normalB])
assert.deepEqual(sortUnassignedManualFirst([normalB,newest,newer,older,normalA]),[newest,newer,older,normalB,normalA])
assert.deepEqual(sortUnassignedManualFirst([{block_id:"b",manual_kind:"色校"},{block_id:"a",manual_kind:"色校"}]).map(x=>x.block_id),["a","b"])
console.log("PASS manual-first / newest-created-first / existing normal order / no mutation / stable tie-break")
