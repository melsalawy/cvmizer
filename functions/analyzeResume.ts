import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';
import OpenAI from 'npm:openai@4.73.0';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { resumeId, jobInput } = await req.json();

    if (!resumeId || !jobInput) {
      return Response.json({ error: 'resumeId and jobInput required' }, { status: 400 });
    }

    // Get resume
    const resumes = await base44.entities.Resume.filter({ id: resumeId });
    const resume = resumes[0];

    if (!resume) {
      return Response.json({ error: 'Resume not found' }, { status: 404 });
    }

    // Initialize OpenAI
    const openai = new OpenAI({
      apiKey: Deno.env.get('OPENAI_API_KEY'),
    });

    // Extract job title and company from input using LLM with better parsing
    console.log('=== EXTRACTING JOB INFO ===');
    console.log('Job input length:', jobInput.length);
    console.log('Job input first 1000 chars:', jobInput.substring(0, 1000));
    
    // First, try to extract structured data with very specific instructions
    const extractJobInfo = await openai.chat.completions.create({
      model: 'gpt-4o',
      messages: [
        {
          role: 'system',
          content: `You are a precise job posting parser. Your ONLY job is to extract the exact job title and company name from job postings.

CRITICAL RULES:
1. Read the ENTIRE posting carefully
2. Look for the main job title in headings or title sections
3. Extract EXACTLY what you see - no substitutions, no interpretations
4. If you see "Automotive Sales Consultant", return "Automotive Sales Consultant"
5. If you see "Customer Service Representative", return "Customer Service Representative"
6. If you see "Software Engineer", return "Software Engineer"
7. NEVER make up or infer job titles
8. Company name should be the hiring company, not job boards like Indeed`
        },
        {
          role: 'user',
          content: `Extract the exact job title and company name from this job posting.

IMPORTANT: Read carefully and extract ONLY what is explicitly stated. The job title is typically in the heading or title section. The company name is the employer, not job boards.

JOB POSTING TEXT:
${jobInput}

Return ONLY valid JSON in this exact format:
{"job_title": "exact title from posting", "company_name": "exact company from posting"}

DO NOT add any other text, explanations, or markdown. ONLY return the JSON object.`
        }
      ],
      response_format: { type: 'json_object' },
      temperature: 0.0
    });

    const jobInfo = JSON.parse(extractJobInfo.choices[0].message.content);
    console.log('=== EXTRACTED JOB INFO ===');
    console.log('Raw LLM response:', extractJobInfo.choices[0].message.content);
    console.log('Parsed job_title:', jobInfo.job_title);
    console.log('Parsed company_name:', jobInfo.company_name);
    
    // Validation: Check if extraction seems reasonable
    const jobTitle = (jobInfo.job_title || 'Target Position').trim();
    const jobCompany = (jobInfo.company_name || 'Target Company').trim();
    
    // Log warning if extraction looks suspicious
    if (jobTitle.toLowerCase().includes('software') && !jobInput.toLowerCase().includes('software engineer')) {
      console.warn('WARNING: Extracted "Software" but job input does not contain "Software Engineer"');
      console.warn('This may be an LLM hallucination. Job input preview:', jobInput.substring(0, 300));
    }
    
    console.log('=== FINAL VALUES ===');
    console.log('Final jobTitle:', jobTitle);
    console.log('Final jobCompany:', jobCompany);

    // Create JobDescription record
    const jobDesc = await base44.entities.JobDescription.create({
      title: jobTitle,
      company_name: jobCompany,
      raw_text: jobInput,
      source_type: 'manual',
      parsed_data: {}
    });

    // Analyze resume against job
    const analysisResponse = await openai.chat.completions.create({
      model: 'gpt-4o',
      messages: [
        {
          role: 'system',
          content: 'You are an expert ATS and recruiting professional who scores resumes accurately.'
        },
        {
          role: 'user',
          content: `Analyze this resume against the job description. Score on ATS (how well it passes automated systems), recruiter readability (how appealing it is to humans), and overall fit.

RESUME:
${resume.raw_text}

JOB DESCRIPTION:
${jobInput}

Return valid JSON with scores 0-100 and analysis:
{
  "ats_score": number,
  "recruiter_score": number,
  "combined_score": number,
  "analysis": {
    "strengths": ["..."],
    "gaps": ["..."],
    "ats_issues": ["..."],
    "recruiter_feedback": ["..."]
  }
}`
        }
      ],
      response_format: { type: 'json_object' },
      temperature: 0.3
    });

    const analysisResult = JSON.parse(analysisResponse.choices[0].message.content);

    // Generate interview questions
    const interviewResponse = await openai.chat.completions.create({
      model: 'gpt-4o',
      messages: [
        {
          role: 'user',
          content: `Generate 5 common interview questions specifically for a ${jobTitle} position at ${jobCompany}. Focus on the ${jobTitle} role requirements.

    RESUME:
    ${resume.raw_text}

    JOB DESCRIPTION:
    ${jobInput}

    CRITICAL: The position is ${jobTitle}. All questions must be directly relevant to ${jobTitle} responsibilities and skills.

    Return valid JSON with an array of questions:
    {
    "questions": [
    {
    "question": "...",
    "why_asked": "...",
    "star_tips": "...",
    "company_context": "..."
    }
    ]
    }`
        }
      ],
      response_format: { type: 'json_object' },
      temperature: 0.4
    });

    const interviewData = JSON.parse(interviewResponse.choices[0].message.content);

    // Generate keyword analysis with ACRM optimization
    const keywordResponse = await openai.chat.completions.create({
      model: 'gpt-4o',
      messages: [
        {
          role: 'system',
          content: 'You are an expert resume optimizer. Use the ACRM framework: Action, Context, Result, Metrics. Make bullets quantified and impactful.'
        },
        {
          role: 'user',
          content: `Analyze the job description and resume. Extract ALL required keywords and skills. Rewrite each bullet using ACRM format with numbers/metrics.

JOB DESCRIPTION:
${jobInput}

RESUME:
${resume.raw_text}

Return ONLY valid JSON (no markdown):
{
  "matched_keywords": ["keyword1", "keyword2"],
  "missing_keywords": ["keyword1", "keyword2"],
  "optimized_bullets": [
    {
      "original": "Original bullet point",
      "optimized": "Optimized bullet with Action-Context-Result-Metrics quantified format",
      "keywords_added": ["kw1", "kw2"],
      "improvement_reason": "Why this is better with metrics"
    }
  ]
}`
        }
      ],
      response_format: { type: 'json_object' },
      temperature: 0.2
    });

    const keywordData = JSON.parse(keywordResponse.choices[0].message.content);

    // Create Optimization record with all required fields
    const optimization = await base44.entities.Optimization.create({
      resume_id: resumeId,
      job_description_id: jobDesc.id,
      user_email: user.email,
      job_title: jobTitle || 'Position',
      company_name: jobCompany || 'Company',
      original_resume_score: 65,
      ats_score: Math.min(100, Math.max(0, analysisResult.ats_score || 65)),
      recruiter_score: Math.min(100, Math.max(0, analysisResult.recruiter_score || 70)),
      combined_score: Math.min(100, Math.max(0, analysisResult.combined_score || 68)),
      analysis: analysisResult.analysis || { strengths: [], gaps: [], ats_issues: [], recruiter_feedback: [] },
      optimized_bullets: keywordData.optimized_bullets || [],
      matched_keywords: keywordData.matched_keywords || [],
      missing_keywords: keywordData.missing_keywords || [],
      interview_questions: interviewData.questions || [],
      status: 'completed'
    });

    // Update subscription optimization count
    const subs = await base44.entities.Subscription.filter({ user_email: user.email });
    if (subs.length > 0) {
      await base44.entities.Subscription.update(subs[0].id, {
        optimizations_used_this_month: (subs[0].optimizations_used_this_month || 0) + 1
      });
    }

    return Response.json({
      success: true,
      optimization: {
        id: optimization.id,
        ats_score: optimization.ats_score,
        recruiter_score: optimization.recruiter_score,
        combined_score: optimization.combined_score,
        job_title: optimization.job_title,
        company_name: optimization.company_name,
        analysis: optimization.analysis
      }
    });

  } catch (error) {
    console.error('Error in analyzeResume:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});