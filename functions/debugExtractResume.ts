import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';
import OpenAI from 'npm:openai@4.73.0';

Deno.serve(async (req) => {
  console.log('=== debugExtractResume function called ===');
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { resumePdfUrl } = await req.json();

    if (!resumePdfUrl) {
      return Response.json({ error: 'resumePdfUrl required' }, { status: 400 });
    }

    const openai = new OpenAI({
      apiKey: Deno.env.get("OPENAI_API_KEY"),
    });

    console.log('Testing extraction for:', resumePdfUrl);

    // Step 1: Try PDF parser
    console.log('\n=== STEP 1: Attempting PDF parser ===');
    let textFromParser = '';
    try {
      const pdfParseResponse = await base44.functions.invoke('parsePdfAdvancedWrapper', {
        pdfUrl: resumePdfUrl
      });

      if (pdfParseResponse.data?.success && pdfParseResponse.data?.rawText) {
        textFromParser = pdfParseResponse.data.rawText;
        console.log('PDF parser succeeded');
        console.log('Text length:', textFromParser.length);
        console.log('First 300 chars:', textFromParser.substring(0, 300));
      } else {
        console.log('PDF parser returned no text');
      }
    } catch (e) {
      console.log('PDF parser failed:', e.message);
    }

    // Step 2: Try OCR/Vision fallback
    console.log('\n=== STEP 2: Attempting OCR/Vision fallback ===');
    let textFromVision = '';
    try {
      const visionExtract = await base44.integrations.Core.InvokeLLM({
        prompt: `Extract ALL text from this resume PDF image. Return ONLY the complete text content, preserving all structure, sections, bullets, and formatting. Do not summarize or optimize - transcribe exactly what you see.`,
        file_urls: [resumePdfUrl]
      });

      if (visionExtract && typeof visionExtract === 'string' && visionExtract.length > 50) {
        textFromVision = visionExtract;
        console.log('Vision extraction succeeded');
        console.log('Text length:', textFromVision.length);
        console.log('First 300 chars:', textFromVision.substring(0, 300));
      } else {
        console.log('Vision extraction returned insufficient text');
      }
    } catch (e) {
      console.log('Vision extraction failed:', e.message);
    }

    // Step 3: Compare and select best
    console.log('\n=== STEP 3: Comparing results ===');
    const textToExtract = textFromVision.length > textFromParser.length ? textFromVision : textFromParser;
    console.log('Using:', textFromVision.length > textFromParser.length ? 'Vision extraction' : 'PDF parser');
    console.log('Final text length:', textToExtract.length);

    // Step 4: Analyze content
    console.log('\n=== STEP 4: Content analysis ===');
    console.log('Full extracted text:');
    console.log('---BEGIN---');
    console.log(textToExtract);
    console.log('---END---');

    const lowerText = textToExtract.toLowerCase();
    console.log('\nSection detection:');
    console.log('- Has "experience":', lowerText.includes('experience'));
    console.log('- Has "professional":', lowerText.includes('professional'));
    console.log('- Has "education":', lowerText.includes('education'));
    console.log('- Has "skill":', lowerText.includes('skill'));

    // Step 5: Try JSON extraction
    console.log('\n=== STEP 5: Attempting JSON extraction ===');
    const extractionPrompt = `You are a resume data extraction expert. Extract resume information into structured JSON.

Resume Text:
${textToExtract}

Return ONLY valid JSON (no markdown):
{
  "contact": {
    "name": "Full name",
    "email": "Email",
    "phone": "Phone",
    "address": "Address"
  },
  "experience": [
    {
      "position": "Job title",
      "company": "Company",
      "dates": "Dates",
      "bullets": ["Bullet 1", "Bullet 2"]
    }
  ],
  "education": [
    {
      "degree": "Degree",
      "university": "School",
      "location": "Location",
      "graduation": "Date"
    }
  ],
  "skills": {
    "Technical": [],
    "Tools": []
  },
  "summary": "Summary text"
}`;

    const extractionResponse = await openai.chat.completions.create({
      model: "gpt-4o",
      messages: [
        {
          role: "system",
          content: "Extract resume data as JSON. Only extract what exists - no fabrication."
        },
        {
          role: "user",
          content: extractionPrompt
        }
      ],
      response_format: { type: "json_object" },
      temperature: 0.1
    });

    const extractedText = extractionResponse.choices[0].message.content;
    const extractedData = JSON.parse(extractedText);

    console.log('JSON extraction succeeded');
    console.log('Extracted data:');
    console.log(JSON.stringify(extractedData, null, 2));

    return Response.json({
      success: true,
      debug: {
        pdfParserTextLength: textFromParser.length,
        visionTextLength: textFromVision.length,
        selectedMethod: textFromVision.length > textFromParser.length ? 'vision' : 'pdfParser',
        rawText: textToExtract,
        sections: {
          hasExperience: lowerText.includes('experience'),
          hasProfessional: lowerText.includes('professional'),
          hasEducation: lowerText.includes('education'),
          hasSkills: lowerText.includes('skill')
        }
      },
      extractedData
    });

  } catch (error) {
    console.error('Error in debugExtractResume:', error.message);
    return Response.json({ 
      error: error.message,
      stack: error.stack 
    }, { status: 500 });
  }
});