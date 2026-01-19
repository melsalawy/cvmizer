import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { optimizationId } = await req.json();

    if (!optimizationId) {
      return Response.json({ error: 'optimizationId is required' }, { status: 400 });
    }

    const optimization = await base44.entities.Optimization.get(optimizationId);
    if (!optimization) {
      return Response.json({ error: 'Optimization not found' }, { status: 404 });
    }

    // Log activity
    await base44.entities.UserActivity.create({
      activity_type: 'resume_shared',
      optimization_id: optimizationId,
      metadata: {
        job_title: optimization.job_title,
        company: optimization.job_company
      }
    });

    // Generate shareable URL
    const baseUrl = Deno.env.get('APP_URL') || 'https://hirefit.app';
    const shareUrl = `${baseUrl}/share/${optimizationId}`;

    return Response.json({
      success: true,
      shareUrl,
      shareText: `Check out my AI-optimized resume for ${optimization.job_title} at ${optimization.job_company}! HireFit Score: ${optimization.combined_score}/100`
    });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});