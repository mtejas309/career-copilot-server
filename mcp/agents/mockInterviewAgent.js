// Agent: Mock Interview
// Generates interview questions based on target role and weak areas,
// and evaluates user answers when submitted
const { generate } = require('../../src/ai/structured');
const { readTools } = require('../executor');

// Step 1: Generate interview questions
async function generateInterviewQuestions(userId) {
  const [profile, resume] = await readTools(userId, [
    'getUserProfile', 'getResumeAnalysis',
  ]);

  return generate('interview', profile, resume);
}

// Step 2: Evaluate a single answer
async function evaluateAnswer(question, answer, role) {
  return generate('evaluation', question, answer, role);
}

// Step 3: Generate final interview summary after all answers
async function generateInterviewSummary(questions, answers) {
  return generate('summary', questions, answers);
}

module.exports = { generateInterviewQuestions, evaluateAnswer, generateInterviewSummary };
