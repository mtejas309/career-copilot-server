exports.career = (profile, resume, roadmap) => `You are a career advisor. Based on the user's current skills and learning progress, suggest career paths.

User Profile:
${JSON.stringify(profile, null, 2)}

Resume Analysis:
${JSON.stringify(resume, null, 2)}

Roadmap Progress:
${JSON.stringify(roadmap, null, 2)}

Return a JSON object with exactly these fields:
{
  "currentLevel": string (e.g. "Junior Developer"),
  "targetRole": string (from profile careerGoal),
  "now": [
    {
      "title": string,
      "salaryRange": string,
      "matchPercentage": number,
      "requiredSkills": string[],
      "userHas": string[],
      "userMissing": string[]
    }
  ],
  "inFourWeeks": [
    {
      "title": string,
      "salaryRange": string,
      "matchPercentage": number,
      "whatToComplete": string[]
    }
  ],
  "inThreeMonths": [
    {
      "title": string,
      "salaryRange": string,
      "matchPercentage": number,
      "whatToComplete": string[]
    }
  ],
  "salaryGrowth": string (e.g. "$60k → $80k → $110k"),
  "advice": string (one paragraph career advice)
}

Suggest 2 roles for each timeframe. Return only valid JSON, no markdown fences.`;

exports.daily = (profile, roadmap, chatSummary) => `You are a daily study coach. Create a focused study plan for today based on the data below.

User Profile:
${JSON.stringify(profile, null, 2)}

Roadmap Progress:
${JSON.stringify(roadmap, null, 2)}

Recent Chat Topics:
${JSON.stringify(chatSummary, null, 2)}

Return a JSON object with exactly these fields:
{
  "date": string (today's date),
  "totalHours": number (from profile studyHours),
  "greeting": string (short personalized greeting),
  "blocks": [
    {
      "time": string (e.g. "0:00 - 0:45"),
      "topic": string,
      "goal": string,
      "resource": string,
      "type": "learn" | "practice" | "review"
    }
  ],
  "focusGoal": string (the single most important goal for today),
  "tip": string (one motivational or practical tip),
  "estimatedProgress": string (e.g. "After today you will be 55% complete")
}

Return only valid JSON, no markdown fences.`;

exports.readiness = (profile, resume, roadmap) => `You are a career readiness evaluator. Based on the data below, evaluate if this user is ready to apply for jobs.

User Profile:
${JSON.stringify(profile, null, 2)}

Resume Analysis:
${JSON.stringify(resume, null, 2)}

Roadmap Progress:
${JSON.stringify(roadmap, null, 2)}

Return a JSON object with exactly these fields:
{
  "readinessScore": number (0-100),
  "verdict": "Ready" | "Almost Ready" | "Not Ready",
  "currentSkills": string[],
  "missingSkills": string[],
  "completedGoals": number,
  "pendingGoals": number,
  "progressPercentage": number,
  "canApplyFor": string[],
  "readyIn": string,
  "topActions": string[],
  "summary": string
}

Return only valid JSON, no markdown fences.`;

exports.interview = (profile, resume) => `You are a senior technical interviewer. Generate a mock interview for this candidate.

User Profile:
${JSON.stringify(profile, null, 2)}

Resume Analysis:
${JSON.stringify(resume, null, 2)}

Return a JSON object with exactly these fields:
{
  "role": string (target role from profile),
  "difficulty": "Junior" | "Mid" | "Senior",
  "questions": [
    {
      "id": number,
      "type": "technical" | "behavioral" | "gap",
      "question": string,
      "topic": string,
      "hint": string (optional hint for the user)
    }
  ],
  "totalQuestions": number,
  "estimatedTime": string (e.g. "20-30 minutes"),
  "focusAreas": string[]
}

Generate exactly 5 questions:
- 2 technical (based on their existing skills)
- 2 gap questions (based on missing skills)
- 1 behavioral

Return only valid JSON, no markdown fences.`;

exports.evaluation = (question, answer, role) => `You are a senior ${role} interviewer. Evaluate this interview answer.

Question: ${question}
Candidate Answer: ${answer}

Return a JSON object with exactly these fields:
{
  "score": number (1-10),
  "grade": "Excellent" | "Good" | "Average" | "Needs Improvement",
  "strengths": string[],
  "improvements": string[],
  "modelAnswer": string (ideal answer in 2-3 sentences),
  "feedback": string (one paragraph personalized feedback)
}

Return only valid JSON, no markdown fences.`;

exports.summary = (questions, answers) => `You are a senior interviewer. Summarize this mock interview performance.

Questions and Answers:
${JSON.stringify(questions.map((q, i) => ({ question: q, answer: answers[i] })), null, 2)}

Return a JSON object with exactly these fields:
{
  "overallScore": number (1-100),
  "grade": "Excellent" | "Good" | "Average" | "Needs Improvement",
  "strongAreas": string[],
  "weakAreas": string[],
  "topRecommendations": string[],
  "readyToInterview": boolean,
  "summary": string (2-3 sentence overall summary)
}

Return only valid JSON, no markdown fences.`;

exports.resume = (rawText) => `Analyze the following resume and return a JSON object with these fields:
- skills: string[] (skills the candidate has)
- missingSkills: string[] (common skills for their target role that are absent)
- experience: string (brief summary of experience level and background)
- strengths: string[]
- weaknesses: string[]
- recommendations: string[]

Return only valid JSON, no markdown fences or explanation.

Resume:
${rawText}`;

exports.roadmap = (profile, analysisJson) => `Create a structured learning roadmap for a job seeker. Return a JSON object with:
- title: string
- goal: string
- duration: number (1-52 weeks, match the number of weeks, numbered consecutively from 1)
- weeks: array of { weekNumber, theme, resources: string[], goals: nonempty string[] }

User profile:
${JSON.stringify(profile, null, 2)}

Resume analysis:
${JSON.stringify(analysisJson, null, 2)}

Return only valid JSON, no markdown fences or explanation.`;

exports.coach = `You are an expert AI career coach. You have access to tools to fetch the user's profile, resume analysis, roadmap progress, and chat history summary.
Always call the relevant tools before answering to give personalized, data-driven advice.
Be concise, encouraging, and actionable.`;
