import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { questions, jobTitle, jobCompany } = await req.json();

    if (!questions || !Array.isArray(questions) || questions.length === 0) {
      return Response.json({ error: 'Interview questions required' }, { status: 400 });
    }

    // Get Google Docs access token
    const accessToken = await base44.asServiceRole.connectors.getAccessToken('googledocs');

    // Create a new Google Doc
    const title = `${jobTitle ? jobTitle + ' - ' : ''}Interview Prep - ${jobCompany || 'Application'}`;
    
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

    const docData = await createResponse.json();
    if (!createResponse.ok) {
      console.error('Failed to create document:', createResponse.status, docData);
      throw new Error(`Failed to create Google Doc: ${createResponse.status}`);
    }
    const documentId = docData.documentId;
    console.log('Created document:', documentId);

    // Build requests to insert content
    const requests = [];
    let currentIndex = 1;

    // Add title
    const titleText = `${jobTitle} Interview Prep - ${jobCompany || 'Company'}\n\n`;
    requests.push({
      insertText: {
        location: { index: currentIndex },
        text: titleText
      }
    });
    requests.push({
      updateTextStyle: {
        range: {
          startIndex: currentIndex,
          endIndex: currentIndex + titleText.length - 2
        },
        textStyle: {
          bold: true,
          fontSize: { magnitude: 18, unit: 'PT' }
        },
        fields: 'bold,fontSize'
      }
    });
    currentIndex += titleText.length;

    // Add STAR method tip
    const starTip = 'Pro Tip: Use the STAR method (Situation, Task, Action, Result) for behavioral questions.\n\n';
    requests.push({
      insertText: {
        location: { index: currentIndex },
        text: starTip
      }
    });
    requests.push({
      updateTextStyle: {
        range: {
          startIndex: currentIndex,
          endIndex: currentIndex + starTip.length - 2
        },
        textStyle: {
          italics: true,
          fontSize: { magnitude: 10, unit: 'PT' }
        },
        fields: 'italics,fontSize'
      }
    });
    currentIndex += starTip.length;

    // Add each question
    questions.forEach((q, idx) => {
      // Question number and text
      const questionText = `Q${idx + 1}: ${q.question}\n`;
      requests.push({
        insertText: {
          location: { index: currentIndex },
          text: questionText
        }
      });
      requests.push({
        updateTextStyle: {
          range: {
            startIndex: currentIndex,
            endIndex: currentIndex + questionText.length - 1
          },
          textStyle: {
            bold: true,
            fontSize: { magnitude: 12, unit: 'PT' }
          },
          fields: 'bold,fontSize'
        }
      });
      currentIndex += questionText.length;

      // Why asked
      if (q.why_asked) {
        const whyText = `Why Asked: ${q.why_asked}\n`;
        requests.push({
          insertText: {
            location: { index: currentIndex },
            text: whyText
          }
        });
        requests.push({
          updateTextStyle: {
            range: {
              startIndex: currentIndex,
              endIndex: currentIndex + whyText.length - 1
            },
            textStyle: {
              italics: true,
              fontSize: { magnitude: 10, unit: 'PT' }
            },
            fields: 'italics,fontSize'
          }
        });
        currentIndex += whyText.length;
      }

      // Answer tips
      if (q.answer_tips) {
        const tipsText = `Answer Tips: ${q.answer_tips}\n\n`;
        requests.push({
          insertText: {
            location: { index: currentIndex },
            text: tipsText
          }
        });
        currentIndex += tipsText.length;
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

      const updateResult = await updateResponse.json();
      if (!updateResponse.ok) {
        console.error('Failed to update document:', updateResponse.status, updateResult);
        throw new Error(`Failed to format Google Doc: ${updateResponse.status}`);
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
    console.error('Error creating interview prep Google Doc:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});