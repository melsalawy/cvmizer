import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { coverLetterText, jobTitle, jobCompany } = await req.json();

    if (!coverLetterText) {
      return Response.json({ error: 'Cover letter text required' }, { status: 400 });
    }

    // Get Google Docs access token
    const accessToken = await base44.asServiceRole.connectors.getAccessToken('googledocs');

    // Create a new Google Doc
    const title = `${jobTitle ? jobTitle + ' - ' : ''}Cover Letter - ${jobCompany || 'Application'}`;
    
    const createResponse = await fetch('https://docs.googleapis.com/v1/documents', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        title: title
      })
    });

    if (!createResponse.ok) {
      const errorData = await createResponse.json();
      console.error('Failed to create document:', errorData);
      throw new Error('Failed to create Google Doc');
    }

    const docData = await createResponse.json();
    const documentId = docData.documentId;
    console.log('Created document:', documentId);

    // Prepare cover letter content
    const contentLines = coverLetterText.split('\n').filter(line => line.trim());

    // Build requests to insert content
    const requests = [];
    let currentIndex = 1;

    contentLines.forEach((line, idx) => {
      if (line.trim()) {
        // Determine if this is a heading (salutation or signature lines)
        const isHeading = line.trim().startsWith('Dear') || 
                         ['Sincerely', 'Best regards', 'Regards', 'Thank you'].some(w => line.trim().startsWith(w));
        
        requests.push({
          insertText: {
            location: { index: currentIndex },
            text: line + '\n'
          }
        });

        if (isHeading && line.trim().startsWith('Dear')) {
          requests.push({
            updateTextStyle: {
              range: {
                startIndex: currentIndex,
                endIndex: currentIndex + line.length
              },
              textStyle: {
                bold: true,
                fontSize: { magnitude: 11, unit: 'PT' }
              },
              fields: 'bold,fontSize'
            }
          });
        }

        currentIndex += line.length + 1;
      }
    });

    // Apply all formatting and content
    if (requests.length > 0) {
      const updateResponse = await fetch(`https://docs.googleapis.com/v1/documents/${documentId}:batchUpdate`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ requests })
      });

      if (!updateResponse.ok) {
        const errorData = await updateResponse.json();
        console.error('Failed to update document:', errorData);
        throw new Error('Failed to format Google Doc');
      }
    }

    // Generate the document URL
    const documentUrl = `https://docs.google.com/document/d/${documentId}/edit`;

    return Response.json({
      success: true,
      documentId,
      documentUrl
    });

  } catch (error) {
    console.error('Error creating cover letter Google Doc:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});