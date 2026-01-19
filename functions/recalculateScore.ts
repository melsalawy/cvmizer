import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { optimizationId, appliedFixes } = await req.json();

    if (!optimizationId) {
      return Response.json({ error: 'optimizationId is required' }, { status: 400 });
    }

    // Get the optimization
    const optimization = await base44.entities.Optimization.get(optimizationId);

    if (!optimization) {
      return Response.json({ error: 'Optimization not found' }, { status: 404 });
    }

    // Build a summary of applied fixes - only the newly applied ones
    const newlyAppliedFixes = appliedFixes
      .map(index => optimization.fix_list?.[index])
      .filter(Boolean);
    
    const appliedFixesSummary = newlyAppliedFixes
      .map(fix => `- ${fix.category}: ${fix.fix}`)
      .join('\n');
    
    if (!appliedFixesSummary || newlyAppliedFixes.length === 0) {
      return Response.json({ error: 'No valid fixes to apply' }, { status: 400 });
    }

    // Use LLM to recalculate scores based on applied fixes
    const recalculationPrompt = `
You are an expert resume and ATS scoring specialist. Based on the following applied fixes to a resume for a specific job, recalculate the resume scores.

APPLIED FIXES:
${appliedFixesSummary}

ORIGINAL SCORES:
- ATS Score: ${optimization.ats_score}
- Recruiter Score: ${optimization.recruiter_score}
- Combined Score: ${optimization.combined_score}

Estimate how much each of these fixes would improve the scores (each fix typically improves by 3-8 points depending on impact).

Return a JSON with:
{
  "new_ats_score": number (0-100),
  "new_recruiter_score": number (0-100),
  "new_combined_score": number (0-100),
  "improvement_summary": "Brief explanation of the improvement"
}

Be realistic and conservative in your estimates. Only major fixes improve scores significantly.
`;

    const result = await base44.integrations.Core.InvokeLLM({
      prompt: recalculationPrompt,
      response_json_schema: {
        type: "object",
        properties: {
          new_ats_score: { type: "number" },
          new_recruiter_score: { type: "number" },
          new_combined_score: { type: "number" },
          improvement_summary: { type: "string" }
        }
      }
    });

    // Update the optimization with new scores
    const updated = await base44.entities.Optimization.update(optimizationId, {
      ats_score: result.new_ats_score,
      recruiter_score: result.new_recruiter_score,
      combined_score: result.new_combined_score
    });

    return Response.json({
      success: true,
      scores: {
        ats_score: result.new_ats_score,
        recruiter_score: result.new_recruiter_score,
        combined_score: result.new_combined_score
      },
      summary: result.improvement_summary
    });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});