/**
 * Easy Gold Upload Alerts
 *
 * Deploy this as a Google Apps Script Web App. It accepts alert requests only
 * when they contain the private token below, and always sends to the fixed
 * recipient (callers cannot choose recipients).
 */

const RECIPIENT_EMAIL = 'tockppd@gmail.com';
const ALERT_TOKEN = 'CHANGE-THIS-TO-YOUR-LONG-PRIVATE-SECRET';

function doPost(e) {
  try {
    var data = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (data.token !== ALERT_TOKEN) {
      throw new Error('Unauthorized alert request');
    }

    var subject = String(data.subject || 'Easy Gold Upload Alert').slice(0, 200);
    var message = String(data.message || 'No details were supplied.');
    var html = '<pre style="font-family:Arial,sans-serif;white-space:pre-wrap">' +
      escapeHtml(message) +
      '</pre>';

    GmailApp.sendEmail(RECIPIENT_EMAIL, subject, message, {
      htmlBody: html,
      name: 'Easy Gold Upload Alerts'
    });

    return jsonResponse({ success: true, sentTo: RECIPIENT_EMAIL, sentAt: new Date().toISOString() });
  } catch (error) {
    return jsonResponse({ success: false, error: String(error) });
  }
}

function doGet() {
  return jsonResponse({ status: 'online', service: 'Easy Gold Upload Alerts' });
}

function authorizeAndSendTest() {
  GmailApp.sendEmail(
    RECIPIENT_EMAIL,
    'Easy Gold Upload Alerts — Gmail test',
    'Success. Google Apps Script is authorized and can send upload alerts.'
  );
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function jsonResponse(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}
