import { app } from "@repo/api";
import { after } from "next/server";

export const maxDuration = 300;

const handler = (request: Request) => app.fetch(request, { after });

export const GET = handler;
export const POST = handler;
export const PUT = handler;
export const PATCH = handler;
export const DELETE = handler;
export const OPTIONS = handler;
