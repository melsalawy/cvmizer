import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';
import { parseResumePdf } from './parsePdfAdvanced.ts';

Deno.serve(async (req) => {
  console.log('=== parsePdfAdvancedWrapper function called ===');
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { pdfUrl } = await req.json();

    if (!pdfUrl) {
      return Response.json({ error: 'pdfUrl required' }, { status: 400 });
    }

    console.log('Fetching PDF from URL:', pdfUrl);
    const pdfResponse = await fetch(pdfUrl);

    if (!pdfResponse.ok) {
      throw new Error(`Failed to fetch PDF: ${pdfResponse.status}`);
    }

    const pdfBuffer = await pdfResponse.arrayBuffer();
    const pdfData = new Uint8Array(pdfBuffer);

    console.log('PDF fetched, size:', pdfData.length, 'bytes');
    console.log('Parsing PDF with advanced parser...');

    const result = await parseResumePdf(pdfData, { detectColors: true });

    console.log('PDF parsed successfully');
    console.log('Raw text length:', result.content.raw_text.length);
    console.log('Text blocks:', result.content.blocks.length);
    console.log('Sections:', Object.keys(result.content.sections));

    return Response.json({
      success: true,
      rawText: result.content.raw_text,
      metadata: result.metadata,
      layout: result.layout,
      sections: result.content.sections
    });

  } catch (error) {
    console.error('Error in parsePdfAdvancedWrapper:', error);
    return Response.json({
      success: false,
      error: error.message
    }, { status: 500 });
  }
});