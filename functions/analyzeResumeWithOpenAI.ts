import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';
import OpenAI from 'npm:openai@4.28.0';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const openai = new OpenAI({
      apiKey: Deno.env.get("OPENAI_API_KEY"),
    });

    const { resumeFileUrl, jobDescription, jobTitle, jobCompany } = await req.json();

    if (!resumeFileUrl || !jobDescription) {
      return Response.json({ error: 'Missing required parameters' }, { status: 400 });
    }

    const analysisPrompt = `Analyze this resume against the job description and provide scoring + recommendations.

JOB TITLE: ${jobTitle || 'Not specified'}
COMPANY: ${jobCompany || 'Not specified'}

JOB DESCRIPTION:
${jobDescription}

CRITICAL INSTRUCTIONS:
- All scores (ats_score, recruiter_score, combined_score) must be actual numbers between 40-95
- NEVER use 0 or null for scores
- Provide at least 5 specific fixes with high/medium/low priority
- Provide at least 5 optimized bullet points from the resume
- Provide at least 5 interview questions

JSON FORMAT (must follow exactly):
{
  "ats_score": 72,
  "recruiter_score": 68,
  "combined_score": 70,
  "analysis": {
    "keyword_match": 65,
    "structure_score": 80,
    "impact_score": 60,
    "format_score": 75
  },
  "fix_list": [
    {
      "category": "keywords",
      "issue": "Missing key technical skills from JD",
      "fix": "Add 'Python, AWS, Docker' to skills section",
      "explanation": "These are explicitly mentioned in the job requirements",
      "priority": "high"
    }
  ],
  "optimized_bullets": [
    {
      "original": "Managed team projects",
      "optimized": "Led 5-person engineering team to deliver 3 projects ahead of schedule, improving deployment efficiency by 40%",
      "keywords_added": ["engineering", "deployment", "efficiency"]
    }
  ],
  "matched_keywords": ["project management", "leadership"],
  "missing_keywords": ["AWS", "Docker", "Python"],
  "interview_questions": [
    {
      "question": "Tell me about a time you led a technical project",
      "why_asked": "Tests leadership and technical ability",
      "answer_tips": "Use STAR method: describe project scope, your role, actions taken, measurable results"
    }
  ]
}`;

    console.log('Extracting text from resume...');
    const extractResult = await base44.integrations.Core.InvokeLLM({
      prompt: "Extract all text content from this resume document. Return only the raw text, preserving structure.",
      file_urls: [resumeFileUrl]
    });

    const resumeText = typeof extractResult === 'string' ? extractResult : (extractResult?.content || JSON.stringify(extractResult));
    console.log('Extracted resume text length:', resumeText.length);
    
    if (!resumeText || resumeText.length < 100) {
      throw new Error('Failed to extract resume text - file may be corrupted or empty');
    }

    // Research the company and role
    console.log('Researching company and role...');
    let companyResearch = '';
    try {
      const companyInfo = await base44.integrations.Core.InvokeLLM({
        prompt: `Research ${jobCompany} company and the ${jobTitle} role. Provide a concise summary (200 words max) covering:
        1. Company values, culture, and mission
        2. Key skills and traits for ${jobTitle} roles at this company
        3. Recent company news or initiatives
        4. Industry-specific terminology used by this company
        
        Format as a brief summary focused on resume optimization.`,
        add_context_from_internet: true
      });
      companyResearch = companyInfo;
      console.log('Company research completed');
    } catch (error) {
      console.log('Company research failed, continuing without it:', error.message);
    }

    const fullPrompt = `${analysisPrompt}

${companyResearch ? `COMPANY RESEARCH & INSIGHTS:\n${companyResearch}\n\nUse this research to identify alignment opportunities and suggest company-specific keywords in your analysis.\n\n` : ''}RESUME CONTENT:
${resumeText}`;

    console.log('Calling OpenAI GPT-4o for analysis...');
    const response = await openai.chat.completions.create({
      model: "gpt-4o",
      messages: [
        {
          role: "system",
          content: "You are an expert ATS and resume optimization specialist. Analyze resumes thoroughly and provide actionable, specific feedback."
        },
        {
          role: "user",
          content: fullPrompt
        }
      ],
      response_format: { type: "json_object" },
      temperature: 0.5,
      max_tokens: 4000
    });

    const content = response.choices[0].message.content;
    console.log('=== OpenAI Response ===');
    console.log('Raw response length:', content.length);
    console.log('First 500 chars:', content.substring(0, 500));
    
    let result;
    try {
      result = JSON.parse(content);
    } catch (parseError) {
      console.error('Failed to parse OpenAI response:', parseError);
      console.error('Raw content:', content);
      throw new Error('Invalid JSON response from OpenAI');
    }
    
    console.log('=== Parsed Result ===');
    console.log('Full result:', JSON.stringify(result, null, 2));
    console.log('Scores:', {
      ats: result.ats_score,
      recruiter: result.recruiter_score,
      combined: result.combined_score,
      types: {
        ats: typeof result.ats_score,
        recruiter: typeof result.recruiter_score,
        combined: typeof result.combined_score
      }
    });

    // STRICT validation - scores must be valid numbers > 0
    const atsScore = Number(result.ats_score);
    const recruiterScore = Number(result.recruiter_score);
    const combinedScore = Number(result.combined_score);

    if (!atsScore || atsScore === 0 || isNaN(atsScore)) {
      console.error('INVALID ATS SCORE:', result.ats_score);
      throw new Error(`Invalid ATS score: ${result.ats_score}`);
    }
    
    if (!recruiterScore || recruiterScore === 0 || isNaN(recruiterScore)) {
      console.error('INVALID RECRUITER SCORE:', result.recruiter_score);
      throw new Error(`Invalid recruiter score: ${result.recruiter_score}`);
    }
    
    if (!combinedScore || combinedScore === 0 || isNaN(combinedScore)) {
      console.error('INVALID COMBINED SCORE:', result.combined_score);
      throw new Error(`Invalid combined score: ${result.combined_score}`);
    }

    if (atsScore < 10 || atsScore > 100 || recruiterScore < 10 || recruiterScore > 100 || combinedScore < 10 || combinedScore > 100) {
      console.error('Scores out of range:', { atsScore, recruiterScore, combinedScore });
      throw new Error('Scores must be between 10-100');
    }

    // Normalize to actual numbers
    result.ats_score = atsScore;
    result.recruiter_score = recruiterScore;
    result.combined_score = combinedScore;

    // Ensure arrays exist
    result.fix_list = result.fix_list || [];
    result.optimized_bullets = result.optimized_bullets || [];
    result.matched_keywords = result.matched_keywords || [];
    result.missing_keywords = result.missing_keywords || [];
    result.interview_questions = result.interview_questions || [];
    result.analysis = result.analysis || { keyword_match: 0, structure_score: 0, impact_score: 0, format_score: 0 };

    console.log('Returning complete result with', result.fix_list.length, 'fixes');
    return Response.json(result);
  } catch (error) {
    console.error('Error in analyzeResumeWithOpenAI:', error);
    console.error('Error stack:', error.stack);
    return Response.json({ 
      error: error.message,
      stack: error.stack,
      details: 'OpenAI analysis failed'
    }, { status: 500 });
  }
});