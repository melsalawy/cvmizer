import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { txnId, status } = await req.json();

    if (!txnId || status !== 'completed') {
      return Response.json({ error: 'Invalid payment' }, { status: 400 });
    }

    // Check if subscription already exists
    const existingSubs = await base44.entities.Subscription.filter({ user_email: user.email });
    
    if (existingSubs.length > 0) {
      // Update existing subscription
      await base44.entities.Subscription.update(existingSubs[0].id, {
        plan_type: 'pro',
        monthly_optimizations: 300,
        optimizations_used: 0,
        paypal_transaction_id: txnId,
        amount_paid: 29,
        status: 'active',
        renewal_date: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()
      });
    } else {
      // Create new subscription
      await base44.entities.Subscription.create({
        user_email: user.email,
        plan_type: 'pro',
        monthly_optimizations: 300,
        optimizations_used: 0,
        paypal_transaction_id: txnId,
        amount_paid: 29,
        status: 'active',
        start_date: new Date().toISOString(),
        renewal_date: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()
      });
    }

    return Response.json({
      success: true,
      message: 'Subscription activated'
    });

  } catch (error) {
    console.error('Error in paypalPayment:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});