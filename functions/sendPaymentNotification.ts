import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { resumeId, jobTitle, jobCompany } = await req.json();

    if (!resumeId) {
      return Response.json({ error: 'resumeId required' }, { status: 400 });
    }

    // Get contact info for this resume
    const contacts = await base44.entities.ContactInfo.filter({ 
      resume_id: resumeId 
    });

    if (!contacts || contacts.length === 0) {
      return Response.json({ success: true, message: 'No contact info found' });
    }

    const contact = contacts[0];

    // Build email body
    const emailBody = `
New Resume Optimization Payment Received!

CANDIDATE INFORMATION:
Name: ${contact.full_name || 'Not provided'}
Email: ${contact.email || 'Not provided'}
Phone: ${contact.phone || 'Not provided'}
Address: ${contact.address || 'Not provided'}

JOB DETAILS:
Target Position: ${jobTitle || 'Not specified'}
Company: ${jobCompany || 'Not specified'}

The candidate has completed payment for resume optimization services.
    `;

    // Send email to admin
    await base44.integrations.Core.SendEmail({
      to: 'melsalawy@gmail.com',
      subject: `New Payment - Resume Optimization for ${contact.full_name || 'Candidate'}`,
      body: emailBody,
      from_name: 'CVMizer'
    });

    return Response.json({ success: true, message: 'Payment notification sent' });
  } catch (error) {
    console.error('Error sending payment notification:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});