import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { url } = await req.json();

    if (!url) {
      return Response.json({ error: 'URL is required' }, { status: 400 });
    }

    // Fetch the webpage
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
      }
    });

    if (!response.ok) {
      return Response.json({ error: `Failed to fetch URL: ${response.statusText}` }, { status: 400 });
    }

    const html = await response.text();

    if (!html || html.length === 0) {
      return Response.json({ error: 'URL returned empty content' }, { status: 400 });
    }

    // Clean HTML - remove scripts and styles, but preserve content
    let cleanHtml = html
      .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
      .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '')
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    // Ensure we have content to work with
    if (cleanHtml.length < 100) {
      return Response.json({ error: 'URL does not contain enough job description content' }, { status: 400 });
    }

    // Use LLM to extract job description from HTML
    const result = await base44.integrations.Core.InvokeLLM({
      prompt: `You are an expert at extracting job descriptions from web pages. Extract the complete job title, company name, and FULL job description from the following web page content.

IMPORTANT: Extract the ENTIRE job description text. Do not truncate or summarize. Include all requirements, responsibilities, qualifications, benefits, and any other job-related information.

Web Content:
${cleanHtml.substring(0, 10000)}

Return ONLY valid JSON with these exact keys:
{
  "job_title": "the full job title (e.g., 'Senior Software Engineer')",
  "company": "the company name (e.g., 'Apple Inc')",
  "job_description": "the complete and full job description text with all details"
}`,
      response_json_schema: {
        type: "object",
        properties: {
          job_title: { type: "string" },
          company: { type: "string" },
          job_description: { type: "string" }
        },
        required: ["job_description"]
      }
    });

    return Response.json(result);
  } catch (error) {
    console.error('Job extraction error:', error);
    return Response.json({ error: error.message || 'Failed to extract job description' }, { status: 500 });
  }
});