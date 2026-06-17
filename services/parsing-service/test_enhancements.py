import sys
import os
from unittest.mock import MagicMock

# Mock dependencies that might be missing in the test environment
sys.modules['psycopg2'] = MagicMock()
sys.modules['psycopg2.extras'] = MagicMock()
sys.modules['redis'] = MagicMock()
sys.modules['spacy'] = MagicMock()

# Add the app directory to sys.path
sys.path.append(os.path.join(os.getcwd(), 'app'))

from extractors.experience_extractor import _detect_career_gaps
from services.parser import _estimate_skill_experience

def test_career_gaps():
    print("Testing Career Gap Detection...")
    mock_entries = [
        {
            "startDate": "2020-01-01",
            "endDate": "2021-01-01",
            "isCurrent": False,
            "title": "Job 1"
        },
        {
            "startDate": "2021-03-01", # 2 month gap
            "endDate": "2022-01-01",
            "isCurrent": False,
            "title": "Job 2"
        },
        {
            "startDate": "2022-01-15", # < 30 day gap (ignored)
            "endDate": None,
            "isCurrent": True,
            "title": "Job 3"
        }
    ]
    
    gaps = _detect_career_gaps(mock_entries)
    print(f"Detected Gaps: {gaps}")
    assert len(gaps) == 1
    assert gaps[0]["months"] >= 1.9
    print("✅ Career Gap Detection Passed")

def test_skill_experience():
    print("\nTesting Skill Experience Estimation...")
    mock_skills = [
        {"name": "Python", "category": "Languages", "confidence": 0.9},
        {"name": "React", "category": "Frontend", "confidence": 0.8},
        {"name": "FastAPI", "category": "Backend", "confidence": 0.9}
    ]
    mock_experience = [
        {
            "startDate": "2020-01-01",
            "endDate": "2021-01-01", # 1 year
            "description": "Developed backend using Python and FastAPI.",
            "title": "Backend Dev"
        },
        {
            "startDate": "2021-01-01",
            "endDate": "2022-01-01", # 1 year
            "description": "Built frontend with React. No other languages used.",
            "title": "Frontend Dev"
        }
    ]
    
    skill_exp = _estimate_skill_experience(mock_skills, mock_experience)
    print(f"Skill Experience: {skill_exp}")
    
    python_exp = next(s for s in skill_exp if s["name"] == "Python")["years"]
    react_exp = next(s for s in skill_exp if s["name"] == "React")["years"]
    fastapi_exp = next(s for s in skill_exp if s["name"] == "FastAPI")["years"]
    
    print(f"DEBUG: Python Exp: {python_exp}, React Exp: {react_exp}, FastAPI Exp: {fastapi_exp}")
    
    assert python_exp == 1.0, f"Expected Python 1.0, got {python_exp}"
    assert react_exp == 1.0, f"Expected React 1.0, got {react_exp}"
    assert fastapi_exp == 1.0, f"Expected FastAPI 1.0, got {fastapi_exp}"
    print("✅ Skill Experience Estimation Passed")

if __name__ == "__main__":
    test_career_gaps()
    test_skill_experience()
    print("\nAll logical validations passed!")
