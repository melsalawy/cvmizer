import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { fileUrl, fileName } = await req.json();

    if (!fileUrl) {
      return Response.json({ error: 'fileUrl required' }, { status: 400 });
    }

    // Extract text from resume using Base44 LLM
    const extractResponse = await base44.integrations.Core.InvokeLLM({
      prompt: `Extract all text content from this resume file. Return raw text only, preserving structure.`,
      file_urls: [fileUrl]
    });

    const rawText = extractResponse;

    // Determine file format
    const fileFormat = fileName.endsWith('.pdf') ? 'pdf' : fileName.endsWith('.docx') ? 'docx' : 'doc';

    // Create Resume entity
    const resumeRecord = await base44.entities.Resume.create({
      file_url: fileUrl,
      file_name: fileName,
      file_format: fileFormat,
      raw_text: rawText,
      parsed_data: {},
      user_email: user.email,
      status: 'extracted'
    });

    return Response.json({
      success: true,
      resume: {
        id: resumeRecord.id,
        file_url: resumeRecord.file_url,
        file_name: resumeRecord.file_name
      }
    });

  } catch (error) {
    console.error('Error in extractResume:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});