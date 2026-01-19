import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';
import OpenAI from 'npm:openai@4.73.0';

Deno.serve(async (req) => {
  console.log('=== extractResumeData function called ===');
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const openai = new OpenAI({
      apiKey: Deno.env.get("OPENAI_API_KEY"),
    });

    const { resumeText, resumePdfUrl, optimizationData } = await req.json();

    let textToExtract = resumeText;

    // If PDF URL provided, try advanced PDF parser with LLM fallback
    if (resumePdfUrl) {
      console.log('Extracting text from PDF URL:', resumePdfUrl);
      
      try {
        // Try advanced PDF parser first
        const pdfParseResponse = await base44.functions.invoke('parsePdfAdvancedWrapper', {
          pdfUrl: resumePdfUrl
        });

        if (pdfParseResponse.data?.success && pdfParseResponse.data?.rawText) {
          textToExtract = pdfParseResponse.data.rawText;
          console.log('PDF parsed successfully, text length:', textToExtract.length);
        } else {
          console.warn('PDF parser returned no text, trying LLM extraction...');
          throw new Error('PDF parser failed, falling back to LLM');
        }
      } catch (pdfError) {
        console.warn('PDF parsing failed, checking if we have minimal text...');
        
        // Check if we got at least some text despite the error
        const minTextLength = (textToExtract || '').trim().length;
        console.log('Text extracted despite error, length:', minTextLength);
        
        if (minTextLength < 100) {
          // Text layer is missing or insufficient - use OCR/vision fallback
          console.warn('Insufficient text extracted (', minTextLength, 'chars). Using OCR fallback via LLM vision...');
          try {
            const ocrExtract = await base44.integrations.Core.InvokeLLM({
              prompt: `Extract ALL text from this resume PDF image. Return ONLY the complete text content, preserving all structure, sections, bullets, and formatting. Do not summarize or optimize - transcribe exactly what you see.`,
              file_urls: [resumePdfUrl]
            });
            
            if (ocrExtract && typeof ocrExtract === 'string' && ocrExtract.length > 100) {
              textToExtract = ocrExtract;
              console.log('OCR extraction succeeded, text length:', textToExtract.length);
            } else {
              throw new Error('OCR extraction returned insufficient text');
            }
          } catch (ocrError) {
            console.error('OCR fallback failed:', ocrError.message);
            return Response.json({
              error: 'Unable to extract text from resume. The PDF may be scanned/flattened without a readable text layer.',
              details: `Initial parser: ${pdfError.message}, OCR fallback: ${ocrError.message}. Please try uploading a PDF with an embedded text layer (export from Word/Google Docs, not Print-to-PDF).`
            }, { status: 400 });
          }
        } else {
          console.log('Partial text extracted despite error, proceeding with available content');
        }
      }
    }

    if (!textToExtract || textToExtract.trim().length < 50) {
      return Response.json({ 
        error: 'Resume appears to be empty or unreadable',
        details: 'Please upload a valid resume with at least some content'
      }, { status: 400 });
    }

    // DEBUG: Log the extracted text to diagnose missing sections
    console.log('=== EXTRACTED TEXT FOR ANALYSIS ===');
    console.log('Total length:', textToExtract.length);
    console.log('First 500 chars:', textToExtract.substring(0, 500));
    console.log('---');
    
    // Check for critical sections
    const hasExperienceSection = textToExtract.toLowerCase().includes('experience') || textToExtract.toLowerCase().includes('professional');
    const hasEducationSection = textToExtract.toLowerCase().includes('education');
    const hasSkillsSection = textToExtract.toLowerCase().includes('skill');
    
    console.log('Section detection:');
    console.log('- Has Experience/Professional section:', hasExperienceSection);
    console.log('- Has Education section:', hasEducationSection);
    console.log('- Has Skills section:', hasSkillsSection);
    console.log('=== END EXTRACTED TEXT DEBUG ===');

    const extractionPrompt = `You are a resume data extraction expert. Your ONLY job is to EXTRACT and PARSE resume information into structured data.

CRITICAL RULES:
1. Extract ONLY information that explicitly exists in the resume - NO fabrication
2. If a field/section is missing or empty in the original - leave it empty in JSON
3. For contact info: extract name, email, phone, address EXACTLY as shown
4. For experience: extract EVERY job position mentioned (even if details are sparse)
5. For education: extract EVERY degree/school mentioned
6. For skills: extract all mentioned skills, tools, technologies, languages
7. Return valid JSON only - no markdown, no code blocks

Resume Text:
${textToExtract}

${optimizationData ? `
Target Job Context (for reference only):
- Job Title: ${optimizationData.job_title}
- Company: ${optimizationData.job_company}
- Industry Keywords: ${optimizationData.keywords || 'N/A'}
` : ''}

Return ONLY valid JSON (no markdown, no code blocks) with this exact structure:
{
  "contact": {
    "name": "Full name as shown",
    "email": "Email or empty string",
    "phone": "Phone or empty string",
    "address": "Address or empty string"
  },
  "experience": [
    {
      "position": "Job title",
      "company": "Company name",
      "dates": "Date range or empty",
      "description": "Full description/bullets as text or empty",
      "bullets": ["Bullet 1", "Bullet 2"] or []
    }
  ],
  "education": [
    {
      "degree": "Degree type or empty",
      "major": "Major/field or empty",
      "university": "School name",
      "location": "City, State or empty",
      "graduation": "Graduation date or empty"
    }
  ],
  "skills": {
    "Technical": [],
    "Tools & Platforms": [],
    "Languages": [],
    "Soft Skills": []
  },
  "summary": "Professional summary if present or empty",
  "certifications": [],
  "raw_extraction_notes": "Any important notes about what was found or missing"
}

EXTRACT AND RETURN JSON NOW:`;

    console.log('Calling OpenAI for data extraction...');
    const extractionResponse = await openai.chat.completions.create({
      model: "gpt-4o",
      messages: [
        {
          role: "system",
          content: "You are a data extraction expert. Extract resume information as structured JSON. Be accurate and only extract what exists - never fabricate."
        },
        {
          role: "user",
          content: extractionPrompt
        }
      ],
      response_format: { type: "json_object" },
      temperature: 0.1
    });

    let extractedText = extractionResponse.choices[0].message.content;
    console.log('=== RAW EXTRACTION RESPONSE ===');
    console.log(extractedText);

    // Clean up any markdown
    extractedText = extractedText.replace(/^```[^\n]*\n/, '').replace(/\n```$/, '').trim();

    let extractedData;
    try {
      extractedData = JSON.parse(extractedText);
      console.log('=== PARSED EXTRACTED DATA ===');
      console.log(JSON.stringify(extractedData, null, 2));
    } catch (e) {
      console.error('Failed to parse extracted JSON:', e);
      console.error('Raw response was:', extractedText.substring(0, 1000));
      return Response.json({ 
        error: 'Failed to parse extracted resume data',
        details: e.message,
        raw: extractedText.substring(0, 500)
      }, { status: 500 });
    }

    // Validate minimum requirements
    if (!extractedData.contact || !extractedData.contact.name) {
      console.error('ERROR: No contact name extracted!');
      return Response.json({
        error: 'Could not extract candidate name from resume',
        details: 'Resume must contain a clear name/header'
      }, { status: 400 });
    }

    if (!extractedData.experience || !Array.isArray(extractedData.experience) || extractedData.experience.length === 0) {
      console.error('ERROR: No experience extracted!');
      return Response.json({
        error: 'No work experience found in resume',
        details: 'Resume must contain at least one job position. Please upload a resume with work history.'
      }, { status: 400 });
    }

    console.log('Resume extraction successful - name:', extractedData.contact.name);
    return Response.json({
      success: true,
      extractedData,
      rawText: textToExtract
    });

  } catch (error) {
    console.error('Fatal error in extractResumeData:', error.message);
    console.error('Stack:', error.stack);
    return Response.json({ 
      error: 'An unexpected error occurred while processing your resume. Please try again.',
      details: error.message 
    }, { status: 500 });
  }
});