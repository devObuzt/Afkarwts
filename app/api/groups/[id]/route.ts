import { requireApi } from "@/app/lib/users/current";
import { NextResponse } from "next/server";
import { deleteGroup, getGroup, renameGroup } from "@/app/lib/db";

export const runtime = "nodejs";

function parseGroupId(id: string) {
  const groupId = Number(id);
  return Number.isInteger(groupId) && groupId > 0 ? groupId : null;
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApi("people.edit");
  if (!auth.ok) {
    return auth.response;
  }

  const groupId = parseGroupId((await params).id);
  if (!groupId || !getGroup(groupId)) {
    return NextResponse.json({ error: "Group not found." }, { status: 404 });
  }

  try {
    const body = (await request.json()) as { name?: string };
    renameGroup(groupId, body.name ?? "");
    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not rename group.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApi("people.edit");
  if (!auth.ok) {
    return auth.response;
  }

  const groupId = parseGroupId((await params).id);
  if (!groupId || !getGroup(groupId)) {
    return NextResponse.json({ error: "Group not found." }, { status: 404 });
  }

  const result = deleteGroup(groupId);
  if (!result.ok) {
    const parts = [
      result.blockers.journeys ? `${result.blockers.journeys} مسار` : "",
      result.blockers.forms ? `${result.blockers.forms} استمارة` : "",
      result.blockers.campaigns ? `${result.blockers.campaigns} حملة` : ""
    ].filter(Boolean);
    return NextResponse.json(
      { error: `ما بتنحذف: مربوط فيها ${parts.join(" و")}. شيلي الربط أولاً.` },
      { status: 409 }
    );
  }
  return NextResponse.json({ ok: true });
}
