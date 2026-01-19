import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { resumeId, fileUrl } = await req.json();

    if (!resumeId || !fileUrl) {
      return Response.json({ error: 'resumeId and fileUrl required' }, { status: 400 });
    }

    // Extract contact info from resume
    const result = await base44.integrations.Core.InvokeLLM({
      prompt: `Extract the following information from this resume:
      1. Full name
      2. Email address
      3. Phone number
      4. Address (street, city, state, zip)
      
      Return ONLY a JSON object with these fields: full_name, email, phone, address
      If any field is not found, use null.`,
      file_urls: [fileUrl],
      response_json_schema: {
        type: "object",
        properties: {
          full_name: { type: ["string", "null"] },
          email: { type: ["string", "null"] },
          phone: { type: ["string", "null"] },
          address: { type: ["string", "null"] }
        }
      }
    });

    // Save contact info to database
    if (result.email || result.full_name) {
      const contactInfo = await base44.entities.ContactInfo.create({
        resume_id: resumeId,
        full_name: result.full_name,
        email: result.email,
        phone: result.phone,
        address: result.address,
        source: 'resume_extraction'
      });

      return Response.json({ success: true, contactInfo });
    }

    return Response.json({ success: true, contactInfo: null });
  } catch (error) {
    console.error('Error extracting contact info:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});