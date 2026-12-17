import { proxyApiRequest } from "../../../../lib/server-api-proxy";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return proxyApiRequest(request, "/auth/google/start?surface=web&format=json");
}
