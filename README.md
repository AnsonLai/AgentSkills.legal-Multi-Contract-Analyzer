# Legal Skill Redline Studio

**Legal Skill Redline Studio** is an AI-powered document processing platform designed for batch contract review. By leveraging Gemini AI and a specialized "Legal Skills" engine, it allows legal professionals to analyze multiple DOCX contracts simultaneously, identifying risks and applying redlines/comments automatically.

![Preview](sample_page.html) <!-- Replace with actual screenshot if available -->

## Features

- **Batch DOCX Processing**: Upload multiple contracts and process them in a single run.
- **AI-Powered Analysis**: Uses Gemini 2.x models to scan for legal risks and compliance issues.
- **Intelligent Skill Selection**: Automatically selects relevant legal "skills" (rules/checklists) based on contract content.
- **Direct Redlining**: Programmatically applies redlines and comments directly into the `.docx` files.
- **Executive Summaries**: Generates high-level risk assessments for each document.
- **Live Preview**: Inspect changes in real-time within the browser before downloading.
- **Batch Export**: Download all processed documents as a single, organized ZIP archive.

## Technology Stack

- **Frontend**: Vanilla HTML5, CSS3, and JavaScript (ES Modules).
- **AI Integration**: Gemini 1.5/2.x API.
- **Document Engine**: Custom logic built on `JSZip` and `docx-preview`.
- **Styling**: Modern CSS with glassmorphism and responsive design.

## Installation and Setup

1.  **Clone the repository**:
    ```bash
    git clone https://github.com/AnsonLai/AgentSkills.legal-Multi-Contract-Analyzer.git
    cd AgentSkills.legal-Multi-Contract-Analyzer
    ```

2.  **Serve the application**:
    Since this is a client-side web app, you can serve it using any local HTTP server:
    ```bash
    # Using Python
    python -m http.server 8002
    ```

3.  **API Key**:
    Obtain a Gemini API key from the [Google AI Studio](https://aistudio.google.com/) and enter it in the "API key" field within the application.

## Usage

1.  **Select Model**: Choose a Gemini model (e.g., Gemini 2.5 Flash) from the settings.
2.  **Optional Context**: Provide company context or extra guidance to tailor the AI's analysis.
3.  **Upload**: Drag and drop `.docx` files into the batch upload area.
4.  **Run**: Click "Run Batch" to start the analysis.
5.  **Review**: Select a document from the queue to see its findings and live preview.
6.  **Download**: Click "Download All" to get your marked-up contracts.

## License

Distributed under the MIT License. See `LICENSE` for more information.

---

Built by **Anson Lai** (2026)
