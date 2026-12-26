import { GoogleBusinessError } from "@/lib/google-business-api";
import { googleBusinessAction, readGooglePublication, resolveGoogleBusinessImage } from "@/lib/google-business-publishing";

type Context = { params: Promise<{ id: string }> };
const reply = (publication: Awaited<ReturnType<typeof readGooglePublication>>) =>
  Response.json({ success: true, publication });

function failure(error: unknown) {
  return Response.json({ success: false,
    message: error instanceof GoogleBusinessError ? error.message : "L’état Google Business n’a pas pu être confirmé. Actualise avant de réessayer." },
  { status: error instanceof GoogleBusinessError ? error.status : 502 });
}

export async function GET(_request: Request, { params }: Context) {
  try {
    const publication = await readGooglePublication((await params).id);
    return Response.json({ success: true, publication, image: await resolveGoogleBusinessImage(publication) });
  }
  catch (error) { return failure(error); }
}

export async function POST(request: Request, { params }: Context) {
  try {
    const body = await request.json().catch(() => null);
    const action = body?.action;
    if (!["publish", "schedule", "cancel", "refresh", "reset"].includes(action)) throw new GoogleBusinessError("Action Google Business invalide.", 400);
    const row = await readGooglePublication((await params).id);
    if (action !== "refresh" && body.updatedAt !== row.updated_at) {
      throw new GoogleBusinessError("La publication a changé. Recharge l’éditeur avant de confirmer.", 409);
    }
    return reply(await googleBusinessAction(row, action, body.date));
  } catch (error) { return failure(error); }
}
