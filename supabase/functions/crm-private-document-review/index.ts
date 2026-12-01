import { serveOfficialPrivateReview } from '../_shared/crm/private-documents/official.mjs';

// Candidate endpoint. Deliberately disabled in source; no deployment requested.
Deno.serve((request) => serveOfficialPrivateReview(request, (name: string) => Deno.env.get(name)));
