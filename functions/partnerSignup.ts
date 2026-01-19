import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const { email, fullName, companyName, industry, website } = await req.json();

    if (!email || !fullName) {
      return Response.json({ error: 'Email and full name are required' }, { status: 400 });
    }

    // Create Partner entity first
    const partner = await base44.asServiceRole.entities.Partner.create({
      company_name: companyName || fullName,
      industry: industry || 'General',
      website: website || '',
      contact_email: email,
      subscription_plan: 'free',
      subscription_status: 'trial',
      verified: false,
      team_members: [
        {
          email: email,
          name: fullName,
          role: 'admin'
        }
      ]
    });

    // Send custom partner confirmation email
    await base44.asServiceRole.integrations.Core.SendEmail({
      from_name: 'CVMizer Partner Team',
      to: email,
      subject: 'Confirm Your Partner Account - CVMizer',
      body: `
<!DOCTYPE html>
<html>
<head>
  <style>
    body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
    .container { max-width: 600px; margin: 0 auto; padding: 20px; }
    .header { background: linear-gradient(135deg, #9333ea 0%, #7c3aed 100%); color: white; padding: 30px; text-align: center; border-radius: 8px 8px 0 0; }
    .content { background: #f8f9fa; padding: 30px; border-radius: 0 0 8px 8px; }
    .button { display: inline-block; background: #9333ea; color: white; padding: 14px 32px; text-decoration: none; border-radius: 6px; font-weight: bold; margin: 20px 0; }
    .features { background: white; padding: 20px; border-radius: 6px; margin: 20px 0; }
    .feature-item { padding: 10px 0; border-bottom: 1px solid #e5e7eb; }
    .feature-item:last-child { border-bottom: none; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1 style="margin: 0;">Welcome to CVMizer Partners!</h1>
    </div>
    <div class="content">
      <p>Hi ${fullName},</p>
      
      <p>Thank you for joining CVMizer as a recruitment partner! We're excited to have ${companyName || 'your company'} on board.</p>
      
      <p><strong>Please confirm your email address to activate your partner account and start posting jobs.</strong></p>
      
      <div style="text-align: center;">
        <a href="CONFIRMATION_LINK" class="button">Confirm Email & Activate Account</a>
      </div>
      
      <div class="features">
        <h3 style="margin-top: 0; color: #9333ea;">Your Partner Benefits:</h3>
        <div class="feature-item">✓ Post unlimited job listings</div>
        <div class="feature-item">✓ AI-powered candidate matching</div>
        <div class="feature-item">✓ Access to optimized resumes</div>
        <div class="feature-item">✓ Team collaboration tools</div>
        <div class="feature-item">✓ Detailed analytics dashboard</div>
      </div>
      
      <p>Once confirmed, you'll be able to:</p>
      <ul>
        <li>Create and manage job postings</li>
        <li>Review matched candidates</li>
        <li>Invite team members</li>
        <li>Track hiring metrics</li>
      </ul>
      
      <p>If you have any questions, our partner success team is here to help!</p>
      
      <p>Best regards,<br>The CVMizer Team</p>
    </div>
  </div>
</body>
</html>
      `
    });

    // Now send the Base44 invitation (this will send the confirmation link)
    await base44.asServiceRole.users.inviteUser(email, 'user');

    return Response.json({ 
      success: true,
      message: 'Partner account created. Check email for confirmation link.',
      partnerId: partner.id 
    });

  } catch (error) {
    console.error('Partner signup error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});