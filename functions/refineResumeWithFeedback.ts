import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';
import OpenAI from 'npm:openai@4.73.0';

Deno.serve(async (req) => {
  console.log('=== refineResumeWithFeedback function called ===');
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      console.error('Unauthorized: no user found');
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const openai = new OpenAI({
      apiKey: Deno.env.get("OPENAI_API_KEY"),
    });

    const { optimizationId, refinementNotes } = await req.json();

    if (!optimizationId) {
      return Response.json({ error: 'Missing optimizationId' }, { status: 400 });
    }

    console.log('Refining optimization:', optimizationId);

    // Get optimization and resume data
    const optimizations = await base44.entities.Optimization.filter({ id: optimizationId });
    const optimization = optimizations[0];

    if (!optimization) {
      return Response.json({ error: 'Optimization not found' }, { status: 404 });
    }

    const resumes = await base44.entities.Resume.filter({ id: optimization.resume_id });
    const resume = resumes[0];

    if (!resume) {
      return Response.json({ error: 'Resume not found' }, { status: 404 });
    }

    // Build recommended improvements text
    const recommendedImprovements = optimization.fix_list
      ?.map(fix => `- [${fix.priority.toUpperCase()}] ${fix.category}: ${fix.fix}`)
      .join('\n') || '';

    // Re-optimize with user feedback AND recommended improvements integrated
    const refinePrompt = `You are enhancing a resume to achieve 95/100+ score by implementing recommended improvements and user-provided achievements.

ORIGINAL RESUME:
${resume.raw_text}

RECOMMENDED IMPROVEMENTS TO IMPLEMENT:
${recommendedImprovements}

USER PROVIDED ACHIEVEMENTS & DETAILS:
${refinementNotes || '(No additional achievements provided)'}

JOB TARGET:
- Title: ${optimization.job_title}
- Company: ${optimization.job_company}
- Description: ${optimization.job_description}

CURRENT SCORES:
- ATS: ${optimization.ats_score}/100
- Recruiter: ${optimization.recruiter_score}/100
- Combined: ${optimization.combined_score}/100

CRITICAL RULES:
1. NEVER change candidate's name, phone, email, or address.
2. NEVER add brackets [ ] or placeholder text.
3. NEVER add fake dates or metrics.
4. Integrate user-provided achievements naturally into relevant sections with authentic detail.
5. Use A-C-R-M formula: Action-Context-Result-Metric with STRONG, VARIED ACTION VERBS (avoid repeating the same verb).
6. Maximum 2 pages - prioritize recent experience (last 10+ years).
7. Include ALL specific, quantifiable details the user provided (metrics, percentages, volumes, targets, tools, team sizes).
8. Use ONLY bullet points (•) for lists - START EVERY BULLET WITH a strong, VARIED action verb.
9. Format ALL dates consistently as "MMM YYYY – MMM YYYY" (e.g., "Jan 2022 – Present").
10. Align with company values and ${optimization.job_title} requirements.
11. Add dedicated SKILLS & TOOLS section organized by category.
12. Target 95/100+ combined score with elite formatting and white space.
13. Make the resume sound naturally human, not AI-generated: vary sentence lengths, mix direct results with contextual bullets, use specific terminology, avoid predictable phrasing, and weave in micro-stories/unique details from user feedback.

ENHANCEMENTS TO MAKE:
1. Implement ALL recommended improvements (prioritize HIGH priority items).
2. Weave in user's specific quantified achievements and details (metrics, tools, contexts) into relevant bullets, using a variety of strong, VARIED action verbs.
3. Ensure bullets reflect natural human language, varying sentence structure and avoiding repetitive/predictable phrasing, thus reducing AI fingerprints.
4. Strengthen impact language aligned with company/role, using specific terms over generic adjectives and avoiding AI-style formalism (e.g., "strong," "dynamic," "effective").
5. Reorganize experience to highlight most relevant recent roles prominently.
6. Format dates consistently throughout resume.
7. Ensure keyword density matches job description, integrating terms naturally without sounding forced.
8. Add generous white space between sections for improved scannability and better visual hierarchy.
9. Keep format professional and ATS-friendly. Weave in micro-stories or unique contextual details from user feedback and recommendations to enhance authenticity.

Return ONLY the enhanced resume text. No explanations.`;

    const refineResponse = await openai.chat.completions.create({
      model: "gpt-4o",
      messages: [
        {
          role: "system",
          content: "You are a professional resume writer and ATS optimization expert. You enhance resumes by integrating user achievements while maintaining factual accuracy."
        },
        {
          role: "user",
          content: refinePrompt
        }
      ],
      temperature: 0.3,
      max_tokens: 4000
    });

    const refinedResumeText = refineResponse.choices[0].message.content;
    console.log('Resume refined with user feedback');

    // Extract structured data from refined resume
    console.log('Extracting refined resume data...');
    const extractRefinedResponse = await base44.functions.invoke('extractResumeData', {
      resumeText: refinedResumeText,
      optimizationData: {
        job_title: optimization.job_title,
        job_company: optimization.job_company
      }
    });

    if (!extractRefinedResponse.data?.success || !extractRefinedResponse.data?.extractedData) {
      console.error('Failed to extract refined resume data:', extractRefinedResponse.data);
      throw new Error(extractRefinedResponse.data?.error || 'Failed to extract refined resume structure');
    }

    const refinedParsedData = extractRefinedResponse.data.extractedData;
    console.log('Refined resume parsed data extracted.');

    // Update Resume entity with refined data
    await base44.entities.Resume.update(resume.id, {
      raw_text: refinedResumeText,
      parsed_data: refinedParsedData
    });
    console.log('Resume entity updated with refined data.');

    // Re-analyze the refined resume
    const analysisPrompt = `Analyze this refined resume and provide updated scores targeting 95/100+.

JOB TITLE: ${optimization.job_title}
COMPANY: ${optimization.job_company}

JOB DESCRIPTION:
${optimization.job_description}

REFINED RESUME:
${refinedResumeText}

Provide JSON with:
{
  "ats_score": number (target 95+),
  "recruiter_score": number (target 95+),
  "combined_score": number (target 95+),
  "analysis": {
    "keyword_match": number,
    "structure_score": number,
    "impact_score": number,
    "format_score": number
  },
  "improvement_percentage": number,
  "key_improvements": [list of improvements made]
}

All scores must be 90-100 for an elite resume.`;

    const analysisResponse = await openai.chat.completions.create({
      model: "gpt-4o",
      messages: [
        {
          role: "system",
          content: "You are an ATS and recruiting expert who scores resumes accurately."
        },
        {
          role: "user",
          content: analysisPrompt
        }
      ],
      response_format: { type: "json_object" },
      temperature: 0.3
    });

    const analysisResult = JSON.parse(analysisResponse.choices[0].message.content);

    // Validate scores
    const newAtsScore = Number(analysisResult.ats_score) || 0;
    const newRecruiterScore = Number(analysisResult.recruiter_score) || 0;
    const newCombinedScore = Number(analysisResult.combined_score) || 0;

    if (newAtsScore === 0 || newRecruiterScore === 0 || newCombinedScore === 0) {
      throw new Error('Analysis returned invalid scores');
    }

    // Generate elite PDF with refined resume
    const jsPDFModule = await import('npm:jspdf@2.5.1');
    const { jsPDF } = jsPDFModule;
    const doc = new jsPDF();

    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const margin = 19;
    const contentWidth = pageWidth - 2 * margin;
    let yPosition = margin;
    let currentPage = 1;

    const sections = refinedResumeText.split('\n\n');

    const checkNewPage = (neededSpace = 10) => {
      if (yPosition > pageHeight - margin - neededSpace) {
        if (currentPage < 2) {
          doc.addPage();
          currentPage++;
          yPosition = margin;
          return true;
        } else {
          yPosition = pageHeight - margin - 5;
          return false;
        }
      }
      return false;
    };

    const addSectionHeader = (text) => {
      checkNewPage(12);
      if (yPosition > margin + 10) yPosition += 5; // Add white space before section
      
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(0, 0, 0);
      doc.text(text.toUpperCase(), margin, yPosition);
      yPosition += 2.5;
      
      doc.setDrawColor(0, 0, 0);
      doc.setLineWidth(0.4);
      doc.line(margin, yPosition, pageWidth - margin, yPosition);
      yPosition += 4.5; // Increased spacing after header for visual hierarchy
    };

    const addBodyText = (text, isBold = false, indent = 0) => {
      checkNewPage(8);
      doc.setFont('helvetica', isBold ? 'bold' : 'normal');
      doc.setFontSize(isBold ? 9.5 : 9.5);
      doc.setTextColor(0, 0, 0);
      
      const wrappedLines = doc.splitTextToSize(text, contentWidth - indent);
      wrappedLines.forEach((line) => {
        checkNewPage(4);
        doc.text(line, margin + indent, yPosition);
        yPosition += 4.2;
      });
    };

    const addBullet = (text) => {
      checkNewPage(8);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      doc.setTextColor(0, 0, 0);
      doc.text('•', margin + 3, yPosition);
      
      const wrappedLines = doc.splitTextToSize(text, contentWidth - 10);
      wrappedLines.forEach((line, i) => {
        checkNewPage(4);
        doc.text(line, margin + 8, yPosition);
        yPosition += 4.3; // Improved line spacing for readability
      });
      yPosition += 1.2; // Better space between bullets for visual hierarchy
    };

    sections.forEach((section, index) => {
      const lines = section.split('\n').filter(l => l.trim());
      if (lines.length === 0) return;

      const firstLine = lines[0].trim();
      
      if (index === 0 && firstLine.length < 60 && !firstLine.includes('@') && !firstLine.match(/\d{3}/)) {
        checkNewPage(18);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(16);
        doc.setTextColor(0, 0, 0);
        doc.text(firstLine.toUpperCase(), margin, yPosition);
        yPosition += 4.5;
        
        const contactLines = lines.slice(1).filter(l => l.trim());
        if (contactLines.length > 0) {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(8.5);
          doc.setTextColor(40, 40, 40);
          
          const combined = contactLines.join(' | ');
          const wrappedContact = doc.splitTextToSize(combined, contentWidth);
          wrappedContact.forEach(line => {
            doc.text(line, margin, yPosition);
            yPosition += 3.5;
          });
        }
        
        doc.setDrawColor(100, 100, 100);
        doc.setLineWidth(0.3);
        doc.line(margin, yPosition + 1, pageWidth - margin, yPosition + 1);
        yPosition += 4;
        return;
      }

      const isHeader = firstLine.length < 50 && 
        (firstLine === firstLine.toUpperCase() || 
         ['EXPERIENCE', 'EDUCATION', 'SKILLS', 'SUMMARY', 'OBJECTIVE', 'PROJECTS', 'CERTIFICATIONS'].some(h => firstLine.toUpperCase().includes(h)));

      if (isHeader) {
        addSectionHeader(firstLine);
        
        lines.slice(1).forEach(line => {
          const trimmed = line.trim();
          if (trimmed) {
            const cleanText = trimmed.replace(/^[-•*]\s*/, '• ');
            addBodyText(cleanText, false, 0);
          }
        });
      }
    });

    // Convert to base64
    const pdfArrayBuffer = doc.output('arraybuffer');
    const pdfBytes = new Uint8Array(pdfArrayBuffer);
    let base64 = '';
    for (let i = 0; i < pdfBytes.length; i++) {
      base64 += String.fromCharCode(pdfBytes[i]);
    }
    const base64PDF = btoa(base64);
    const resumeDownloadUrl = `data:application/pdf;base64,${base64PDF}`;

    // Update optimization
    await base44.entities.Optimization.update(optimizationId, {
      ats_score: newAtsScore,
      recruiter_score: newRecruiterScore,
      combined_score: newCombinedScore,
      analysis: analysisResult.analysis
    });

    // Generate cover letter to include in response
    console.log('Generating cover letter for refined resume...');
    const coverLetterResponse = await openai.chat.completions.create({
      model: "gpt-4o",
      messages: [
        {
          role: "system",
          content: "You are a professional career coach and cover letter expert. Write compelling, personalized cover letters."
        },
        {
          role: "user",
          content: `Create a 1-page cover letter for this candidate applying to ${optimization.job_company} for ${optimization.job_title}.

REFINED RESUME:
${refinedResumeText}

JOB DESCRIPTION:
${optimization.job_description}

REQUIREMENTS:
- Exactly 1 page, 3 paragraphs max (250-300 words)
- Highlight 2-3 key achievements aligned with job requirements
- Professional, personalized, specific to role
- Address: "Dear Hiring Manager" if no specific name available
- Return ONLY the formatted cover letter text. No explanations or commentary.`
        }
      ],
      temperature: 0.5,
      max_tokens: 1000
    });

    const coverLetterText = coverLetterResponse.choices[0].message.content;
    console.log('Cover letter generated for refined resume');

    console.log('Returning refined resume with new scores');
    return Response.json({
      success: true,
      newScores: {
        ats_score: newAtsScore,
        recruiter_score: newRecruiterScore,
        combined_score: newCombinedScore
      },
      improvement_percentage: analysisResult.improvement_percentage || 0,
      resumePdfUrl: resumeDownloadUrl,
      refinedParsedData: refinedParsedData,
      refinedResumeText: refinedResumeText,
      coverLetterText: coverLetterText
    });
  } catch (error) {
    console.error('Error in refineResumeWithFeedback:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});