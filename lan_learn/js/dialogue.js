// Dialogue Page JavaScript
class DialoguePage {
    constructor() {
        this.originalDialogue = '';
        this.modifiedDialogue = [];
        this.learnerNames = [];
        this.currentConversationIndex = 0;
        this.currentLineIndex = -1;
        this.isLoading = false;
        this.currentLanguage = 'English';
        this.useGroupedMode = true; // true = 4 people for 4 conversations, false = random
        this.groupSelectionMode = 'auto'; // 'auto' or 'manual'
        this.manualSelectedGroup = []; // Manually selected 4 participants
        this.currentGroupNames = []; // Track current group members for display
        this.groupNamesMap = {}; // Map of groupIndex -> array of 4 names
        this.usedParticipants = []; // Track which participants have been used for fair rotation
        this.conversationLengthMode = 'auto'; // 'auto', '4', '8', '12', or 'manual'
        this.conversationLengthValue = 10; // Number of conversation lines/turns

        // Auto-advance (dialog-to-dialog) settings
        this.autoAdvanceEnabled = true;
        this.autoAdvanceInitialDelayMs = 4000; // first line in a new conversation
        this.autoAdvanceDelayMs = 3000; // subsequent lines
        this.autoAdvanceTimeoutId = null;

        // Keep initial-vs-normal gap consistent when changing speed via slider
        this.autoAdvanceInitialOffsetMs = Math.max(0, this.autoAdvanceInitialDelayMs - this.autoAdvanceDelayMs);
        this.init();
    }

    init() {
        this.setupEventListeners();
        console.log('Dialogue Page initialized');
    }

    setupEventListeners() {
        // Conversation selector
        const conversationSelector = document.getElementById('conversation-selector');
        if (conversationSelector) {
            conversationSelector.addEventListener('change', (e) => {
                this.setCurrentConversation(parseInt(e.target.value));
            });
        }

        // Navigation buttons
        const prevConversationBtn = document.getElementById('prev-conversation-btn');
        const nextConversationBtn = document.getElementById('next-conversation-btn');
        const prevLineBtn = document.getElementById('prev-line-btn');
        const nextLineBtn = document.getElementById('next-line-btn');
        const toggleAutoAdvanceBtn = document.getElementById('toggle-auto-advance-btn');
        const speedSlider = document.getElementById('speed-slider');

        if (prevConversationBtn) {
            prevConversationBtn.addEventListener('click', () => this.previousConversation());
        }

        if (nextConversationBtn) {
            nextConversationBtn.addEventListener('click', () => this.nextConversation());
        }

        if (prevLineBtn) {
            prevLineBtn.addEventListener('click', () => this.previousLine());
        }

        if (nextLineBtn) {
            nextLineBtn.addEventListener('click', () => this.nextLine());
        }

        if (toggleAutoAdvanceBtn) {
            toggleAutoAdvanceBtn.addEventListener('click', () => this.toggleAutoAdvance());
            this._syncAutoAdvanceButton();
        }

        if (speedSlider) {
            this._initSpeedSlider(speedSlider);
            speedSlider.addEventListener('input', (e) => {
                const value = parseInt(e.target.value, 10);
                this.setAutoAdvanceSpeed(value);
            });
        }

        // Mode selection button and dropdown
        this.setupModeSelection();
    }

    _initSpeedSlider(speedSlider) {
        // Ensure default knob starts in the middle based on current code value
        const min = 1000;
        const max = Math.max(min + 1000, (this.autoAdvanceDelayMs * 2) - min);
        speedSlider.min = String(min);
        speedSlider.max = String(max);
        speedSlider.step = '250';
        speedSlider.value = String(this.autoAdvanceDelayMs);
        this._updateSpeedValueUI(this.autoAdvanceDelayMs);
    }

    _updateSpeedValueUI(delayMs) {
        const el = document.getElementById('speed-value');
        if (!el) return;
        el.textContent = `${(delayMs / 1000).toFixed(1)}s`;
    }

    setAutoAdvanceSpeed(delayMs) {
        const safeDelayMs = Math.max(250, Number.isFinite(delayMs) ? delayMs : this.autoAdvanceDelayMs);
        this.autoAdvanceDelayMs = safeDelayMs;
        this.autoAdvanceInitialDelayMs = safeDelayMs + this.autoAdvanceInitialOffsetMs;
        this._updateSpeedValueUI(safeDelayMs);

        // If currently running, reschedule with new speed
        if (this.autoAdvanceEnabled) {
            if (this._hasNextLine() || this._hasNextConversation()) {
                const delay = this._isAtFirstLearnerLine()
                    ? this.autoAdvanceInitialDelayMs
                    : this.autoAdvanceDelayMs;
                this._scheduleAutoAdvance(delay);
            } else {
                this.stopAutoAdvance();
            }
        }
    }

    toggleAutoAdvance() {
        this.autoAdvanceEnabled = !this.autoAdvanceEnabled;

        if (!this.autoAdvanceEnabled) {
            this.stopAutoAdvance();
        } else {
            // When resuming, prefer the "initial delay" if currently at the first learner line
            if (this._hasNextLine() || this._hasNextConversation()) {
                const delay = this._isAtFirstLearnerLine()
                    ? this.autoAdvanceInitialDelayMs
                    : this.autoAdvanceDelayMs;
                this._scheduleAutoAdvance(delay);
            }
        }

        this._syncAutoAdvanceButton();
    }

    _isAtFirstLearnerLine() {
        if (this.currentConversationIndex >= this.modifiedDialogue.length) return false;
        if (this.currentLineIndex < 0) return false;

        const conversation = this.modifiedDialogue[this.currentConversationIndex];
        const lines = conversation.split('\n');
        const firstLearnerLineIndex = lines.findIndex(line => line.includes('learner-name'));
        return firstLearnerLineIndex >= 0 && this.currentLineIndex === firstLearnerLineIndex;
    }

    _syncAutoAdvanceButton() {
        const btn = document.getElementById('toggle-auto-advance-btn');
        if (!btn) return;

        const isPaused = !this.autoAdvanceEnabled;
        btn.classList.toggle('is-paused', isPaused);
        btn.title = isPaused ? 'Resume auto scroll' : 'Pause auto scroll';
        btn.setAttribute('aria-label', isPaused ? 'Resume auto scroll' : 'Pause auto scroll');

        // Swap icon (lucide)
        btn.innerHTML = `<i data-lucide="${isPaused ? 'play' : 'pause'}"></i>`;
        if (typeof lucide !== 'undefined') {
            lucide.createIcons();
        }
    }

    stopAutoAdvance() {
        if (this.autoAdvanceTimeoutId) {
            clearTimeout(this.autoAdvanceTimeoutId);
            this.autoAdvanceTimeoutId = null;
        }
    }

    resumeAutoAdvance() {
        if (!this.autoAdvanceEnabled) return;
        if (this.isLoading) return;
        if (!this._hasNextLine() && !this._hasNextConversation()) return;
        this._scheduleAutoAdvance(this.autoAdvanceDelayMs);
    }

    _scheduleAutoAdvance(delayMs) {
        if (!this.autoAdvanceEnabled) return;
        this.stopAutoAdvance();
        this.autoAdvanceTimeoutId = setTimeout(() => {
            this.autoAdvanceTimeoutId = null;
            this._autoAdvanceTick();
        }, delayMs);
    }

    _autoAdvanceTick() {
        if (!this.autoAdvanceEnabled) return;
        if (this.isLoading) return;

        const didAdvance = this.nextLine({ fromAutoAdvance: true });
        if (didAdvance) {
            this._scheduleAutoAdvance(this.autoAdvanceDelayMs);
            return;
        }

        // If conversation ended, jump to next conversation automatically
        if (this._hasNextConversation()) {
            this.setCurrentConversation(this.currentConversationIndex + 1);
            return; // setCurrentConversation schedules the initial delay
        }

        // Last conversation finished
        this.stopAutoAdvance();
    }

    _hasNextLine() {
        if (this.currentConversationIndex >= this.modifiedDialogue.length) return false;
        if (this.currentLineIndex < 0) return false;

        // Check conversation length limit
        if (this.conversationLengthMode !== 'auto') {
            const scriptText = document.getElementById('script-text');
            if (scriptText) {
                const lines = scriptText.querySelectorAll('.conversation-line');
                const dialogueLines = Array.from(lines).filter((line, idx) => {
                    const text = line.textContent || line.innerText;
                    return text.includes(':') && text.trim().length > 0 && idx <= this.currentLineIndex;
                });
                
                // If we've reached the limit, no next line in this conversation
                if (dialogueLines.length >= this.conversationLengthValue) {
                    return false;
                }
            }
        }

        const conversation = this.modifiedDialogue[this.currentConversationIndex];
        const lines = conversation.split('\n');
        return this.currentLineIndex < lines.length - 1;
    }

    _hasNextConversation() {
        return this.currentConversationIndex >= 0 &&
               this.currentConversationIndex < this.modifiedDialogue.length - 1;
    }

    async initializeWithLearners(learnerNames) {
        this.learnerNames = learnerNames || [];
        if (this.learnerNames.length === 0) {
            this.showError('No learners selected. Please go back and select learners.');
            return;
        }

        await this.loadDialogue();
    }

    async loadDialogue() {
        this.setLoading(true);
        
        try {
            // Use embedded dialogue data instead of fetching files
            if (typeof getDialogueForLanguage === 'undefined') {
                throw new Error('Dialogue data not loaded. Please ensure dialogue-data.js is included.');
            }
            
            const dialogueText = getDialogueForLanguage(this.currentLanguage);
            
            if (!dialogueText || dialogueText.trim() === '') {
                throw new Error(`No dialogue content found for language: ${this.currentLanguage}`);
            }

            this.originalDialogue = dialogueText;
            
            // Apply translation if needed
            await this.applyTranslation();
            
            this.processDialogue();
            
            // Only proceed if dialogue was processed successfully
            if (!this.modifiedDialogue || this.modifiedDialogue.length === 0) {
                throw new Error('Failed to process dialogue. No conversations available.');
            }
            
            this.populateConversationSelector();
            this.setCurrentConversation(0);
            
            // Update group members display after initial load
            this.updateGroupMembersDisplay();
            
        } catch (error) {
            console.error('Error loading dialogue:', error);
            this.showError(`Failed to load dialogue script for ${this.currentLanguage}. Available languages: ${getAvailableLanguages().join(', ')}`);
            
            // Navigate back to home after a delay
            setTimeout(() => {
                if (app) {
                    app.showPage('home');
                }
            }, 5000);
        } finally {
            this.setLoading(false);
        }
    }

    async applyTranslation() {
        if (window.app && window.app.translationService) {
            const currentLang = window.app.translationService.getCurrentLanguage();
            if (currentLang !== 'en') {
                try {
                    // For Google Translate Widget, the translation happens automatically
                    // when the content is displayed. We just need to ensure the service is ready.
                    console.log(`Translation will be applied for language: ${currentLang}`);
                    
                    // Update language display
                    const currentLanguageElement = document.getElementById('current-language');
                    if (currentLanguageElement) {
                        const langName = window.app.translationService.getSupportedLanguages()[currentLang] || 'English';
                        currentLanguageElement.textContent = langName;
                    }
                } catch (error) {
                    console.error('Translation setup failed:', error);
                }
            }
        }
    }

    async refreshCurrentDialogue() {
        // Store current state
        const currentConversation = this.currentConversationIndex;
        const currentLine = this.currentLineIndex;
        
        // Reload dialogue with current translation
        await this.loadDialogue();
        
        // Restore state if possible
        if (currentConversation >= 0 && currentConversation < this.modifiedDialogue.length) {
            setTimeout(() => {
                this.setCurrentConversation(currentConversation);
                if (currentLine >= 0) {
                    this.currentLineIndex = currentLine;
                    this.displayConversation();
                    this.scrollToHighlightedLine();
                    if (this.autoAdvanceEnabled) {
                        this.resumeAutoAdvance();
                    }
                }
            }, 500);
        }
    }

    processDialogue() {
        if (!this.originalDialogue || this.learnerNames.length === 0) {
            console.error('Cannot process dialogue: originalDialogue or learnerNames is empty');
            this.modifiedDialogue = [];
            return;
        }

        try {
            console.log('Processing dialogue with learners:', this.learnerNames);
            // Reset used participants tracking when starting fresh dialogue processing
            // (Keep existing if just reprocessing with same settings)
            if (!this.usedParticipants) {
                this.usedParticipants = [];
            }
            // Replace speaker names with learner names using 4-name rotation
            const modifiedText = this.replaceAllBeforeColonWithLearners(this.originalDialogue, this.learnerNames);
            
            if (!modifiedText || modifiedText.trim() === '') {
                console.error('Modified dialogue text is empty');
                this.modifiedDialogue = [];
                this.showError('Failed to process dialogue. Please try again.');
                return;
            }
            
            // Check if replacement worked - look for "Person" in the result
            if (modifiedText.includes('Person 1:') || modifiedText.includes('Person 2:')) {
                console.warn('Warning: Person X patterns still found in modified text. Replacement may have failed.');
            }
            
            // Split into conversations
            this.modifiedDialogue = this.splitIntoConversations(modifiedText);
            
            if (!this.modifiedDialogue || this.modifiedDialogue.length === 0) {
                console.error('No conversations found after processing. Modified text length:', modifiedText.length);
                this.modifiedDialogue = [];
                this.showError('No conversations found. Please check your dialogue data.');
                return;
            }
            
            console.log(`Successfully processed ${this.modifiedDialogue.length} conversations`);
            // Log first conversation to verify replacement
            if (this.modifiedDialogue.length > 0) {
                console.log('First conversation sample:', this.modifiedDialogue[0].substring(0, 200));
            }
            
            // Update group members display and panel visibility
            this.updateGroupPanelVisibility();
            this.updateGroupMembersDisplay();
        } catch (error) {
            console.error('Error processing dialogue:', error);
            this.modifiedDialogue = [];
            this.showError('An error occurred while processing the dialogue. Please try again.');
        }
    }

    replaceAllBeforeColonWithLearners(text, learners) {
        if (!text || !Array.isArray(learners) || learners.length === 0) {
            console.error('replaceAllBeforeColonWithLearners: Invalid input', { text: !!text, learners: learners.length });
            return text;
        }

        try {
            console.log('replaceAllBeforeColonWithLearners called with', learners.length, 'learners');
            // Clear group names map when processing starts
            this.groupNamesMap = {};
            
            // If random mode, use original random assignment
            if (!this.useGroupedMode) {
                return this.replaceAllBeforeColonWithLearnersRandom(text, learners);
            }

            // Grouped mode: 4 people for 4 conversations
            const availableLearners = learners; // Use all available learners
            const conversationsPerGroup = 4;
            
            console.log('Processing in grouped mode with', availableLearners.length, 'learners');
            
            // Preprocess: Replace all "Person X:" patterns first to ensure they're caught
            let preprocessedText = text.replace(/Person\s+\d+\s*:/gi, 'SPEAKER_PLACEHOLDER:');
            
            // Split text into conversations first
            const conversationMatches = [];
            const lines = preprocessedText.split('\n');
            let currentConversationIndex = -1;

            // First pass: identify which conversation each line belongs to
            lines.forEach((line) => {
                if (line.match(/^Conversation\s+\d+/i)) {
                    currentConversationIndex++;
                }
                conversationMatches.push({
                    line: line,
                    conversationIndex: currentConversationIndex
                });
            });

            // Initialize first group if we have any conversations
            let resultLines = [];
            let currentGroupIndex = -1;
            let localGroupNames = [];
            let namesUsedInCurrentGroup = 0; // Don't reset between conversations in same group - ensures all names are used before repeat

            // Helper function to initialize a group with names
            const initializeGroup = () => {
                if (this.groupSelectionMode === 'manual' && this.manualSelectedGroup.length >= 4) {
                    // Use manually selected group (4 or more participants)
                    // For grouped mode, we use 4 at a time, cycling through all selected
                    const startIndex = (currentGroupIndex * 4) % this.manualSelectedGroup.length;
                    const endIndex = startIndex + 4;
                    if (endIndex <= this.manualSelectedGroup.length) {
                        localGroupNames = [...this.manualSelectedGroup].slice(startIndex, endIndex);
                    } else {
                        // Wrap around: take from start and end
                        const firstPart = this.manualSelectedGroup.slice(startIndex);
                        const secondPart = this.manualSelectedGroup.slice(0, 4 - firstPart.length);
                        localGroupNames = [...firstPart, ...secondPart];
                    }
                } else {
                    // Auto mode: Select 4 random names with fair rotation
                    // Get participants that haven't been used yet
                    let unusedParticipants = availableLearners.filter(name => 
                        !this.usedParticipants.includes(name)
                    );
                    
                    // If all participants have been used, reset the used list and use all learners
                    if (unusedParticipants.length < 4) {
                        this.usedParticipants = [];
                        unusedParticipants = [...availableLearners]; // Create new array with all learners
                    }
                    
                    // Select 4 random names from unused participants
                    const shuffled = this.shuffleArray([...unusedParticipants]);
                    localGroupNames = shuffled.slice(0, Math.min(4, shuffled.length));
                    
                    // If we have fewer than 4 unused, fill from remaining
                    if (localGroupNames.length < 4 && availableLearners.length > 0) {
                        const needed = 4 - localGroupNames.length;
                        const remaining = availableLearners.filter(name => 
                            !localGroupNames.includes(name)
                        );
                        const shuffledRemaining = this.shuffleArray([...remaining]);
                        localGroupNames = localGroupNames.concat(
                            shuffledRemaining.slice(0, needed)
                        );
                    }
                    
                    // Mark these participants as used
                    localGroupNames.forEach(name => {
                        if (!this.usedParticipants.includes(name)) {
                            this.usedParticipants.push(name);
                        }
                    });
                }
                
                // Ensure we have at least one name
                if (localGroupNames.length === 0 && availableLearners.length > 0) {
                    localGroupNames = [availableLearners[0]];
                }
                
                // Store for display - map by group index
                this.groupNamesMap[currentGroupIndex] = [...localGroupNames];
                this.currentGroupNames = [...localGroupNames];
                
                // Reset counter when starting a new group
                namesUsedInCurrentGroup = 0;
            };

            // Helper function to get next name ensuring all are used before repeat
            const getNextName = () => {
                if (localGroupNames.length === 0) return null;
                
                // Simple rotation: cycle through all names before repeating
                // This ensures we use all 4 names before any name repeats
                const nameIndex = namesUsedInCurrentGroup % localGroupNames.length;
                const selectedName = localGroupNames[nameIndex];
                
                return selectedName;
            };

            conversationMatches.forEach((match) => {
                const conversationIndex = match.conversationIndex;
                let line = match.line;
                
                // Check if line matches any pattern with colon (speaker: text)
                // This will match both "Person X:" (already preprocessed to "SPEAKER_PLACEHOLDER:") and any other speaker pattern
                const personMatch = line.match(/^(.+?)\s*:(.*)$/);
                
                if (personMatch) {
                    const beforeColon = personMatch[1].trim();
                    const afterColon = personMatch[2];
                    
                    // Check if this is a speaker line that needs replacement (SPEAKER_PLACEHOLDER or Person X)
                    const isSpeakerLine = beforeColon === 'SPEAKER_PLACEHOLDER' || /^Person\s+\d+$/i.test(beforeColon);
                    
                    // Process lines that belong to conversations
                    if (conversationIndex >= 0) {
                        const groupIndex = Math.floor(conversationIndex / conversationsPerGroup);

                        // If we've moved to a new group, select 4 new random names and reset counter
                        if (groupIndex !== currentGroupIndex) {
                            currentGroupIndex = groupIndex;
                            initializeGroup();
                            console.log(`Initialized group ${groupIndex} with names:`, localGroupNames);
                        }
                        
                        // ALWAYS replace speaker lines (SPEAKER_PLACEHOLDER or Person X) with actual names
                        if (isSpeakerLine && localGroupNames.length > 0) {
                            const assignedName = getNextName();
                            namesUsedInCurrentGroup++;

                            if (assignedName) {
                                // Replace with actual name
                                resultLines.push(`<span class="learner-name"><strong>${assignedName}</strong></span>:<span class="conversation-text">${afterColon}</span>`);
                            } else {
                                // Fallback: just show the text without speaker
                                resultLines.push(`<span class="conversation-text">${afterColon}</span>`);
                            }
                        } else if (isSpeakerLine) {
                            // Speaker line but no names available - remove speaker, show text
                            resultLines.push(`<span class="conversation-text">${afterColon}</span>`);
                        } else {
                            // Not a speaker line (might be a title or other text) - keep as is
                            resultLines.push(line);
                        }
                    } else {
                        // Line before first conversation
                        if (isSpeakerLine) {
                            // Remove speaker, show text
                            resultLines.push(`<span class="conversation-text">${afterColon}</span>`);
                        } else {
                            resultLines.push(line);
                        }
                    }
                } else {
                    // No colon in line - check if it contains Person X pattern or placeholder
                    if (line.match(/Person\s+\d+/i) || line.match(/SPEAKER_PLACEHOLDER/i)) {
                        // Remove Person X pattern from anywhere in the line
                        const cleanedLine = line.replace(/Person\s+\d+/gi, '').replace(/SPEAKER_PLACEHOLDER/gi, '').trim();
                        resultLines.push(cleanedLine || line);
                    } else {
                        resultLines.push(line);
                    }
                }
            });

            const result = resultLines.join('\n');
            
            // Verify replacement worked
            const personCount = (result.match(/Person\s+\d+:/gi) || []).length;
            if (personCount > 0) {
                console.warn(`Warning: Found ${personCount} "Person X:" patterns still in result. Replacement may be incomplete.`);
                console.log('Sample of result:', result.substring(0, 500));
            } else {
                console.log('Successfully replaced all Person X patterns');
            }
            
            return result || text;
        } catch (error) {
            console.error('Error in replaceAllBeforeColonWithLearners:', error);
            console.error('Error stack:', error.stack);
            return text;
        }
    }

    replaceAllBeforeColonWithLearnersRandom(text, learners) {
        // Random assignment with NO repeats within conversation
        if (!text || !Array.isArray(learners) || learners.length === 0) {
            return text;
        }

        // In random mode, clear group names to hide the panel
        this.currentGroupNames = [];

        // Track conversations and used names per conversation
        const lines = text.split('\n');
        const resultLines = [];
        let currentConversationIndex = -1;
        let conversationUsedNames = [];

        lines.forEach((line) => {
            // Detect new conversation
            if (line.match(/^Conversation\s+\d+/i)) {
                currentConversationIndex++;
                conversationUsedNames = []; // Reset for new conversation
            }

            const personMatch = line.match(/^(.+?)\s*:(.*)$/);
            
            if (personMatch && currentConversationIndex >= 0) {
                const afterColon = personMatch[2];
                
                // Get available names (not used in this conversation yet)
                const availableNames = learners.filter(name => 
                    !conversationUsedNames.includes(name)
                );

                let assignedName;
                if (availableNames.length > 0) {
                    // Randomly select from available names
                    const randomIndex = Math.floor(Math.random() * availableNames.length);
                    assignedName = availableNames[randomIndex];
                } else {
                    // All names used in this conversation, reset and start over
                    conversationUsedNames = [];
                    const randomIndex = Math.floor(Math.random() * learners.length);
                    assignedName = learners[randomIndex];
                }

                conversationUsedNames.push(assignedName);

                resultLines.push(`<span class="learner-name"><strong>${assignedName}</strong></span>:<span class="conversation-text">${afterColon}</span>`);
            } else {
                resultLines.push(line);
            }
        });

        return resultLines.join('\n');
    }

    shuffleArray(array) {
        for (let i = array.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [array[i], array[j]] = [array[j], array[i]];
        }
        return array;
    }

    splitIntoConversations(text) {
        const lines = text.split('\n');
        const conversations = [];
        let currentConversation = '';

        for (const line of lines) {
            if (line.includes('Conversation ') && currentConversation.trim() !== '') {
                conversations.push(currentConversation.trim());
                currentConversation = '';
            }
            currentConversation += line + '\n';
        }

        if (currentConversation.trim() !== '') {
            conversations.push(currentConversation.trim());
        }

        return conversations.filter(conv => conv.trim() !== '');
    }

    populateConversationSelector() {
        const selector = document.getElementById('conversation-selector');
        if (!selector) return;

        selector.innerHTML = '';
        
        this.modifiedDialogue.forEach((conversation, index) => {
            const option = document.createElement('option');
            option.value = index;
            option.textContent = `Conversation ${index + 1}`;
            selector.appendChild(option);
        });
    }

    setCurrentConversation(index) {
        if (index < 0 || index >= this.modifiedDialogue.length) {
            return;
        }

        this.currentConversationIndex = index;
        this.currentLineIndex = -1;
        this.stopAutoAdvance();
        
        // Update conversation selector
        const selector = document.getElementById('conversation-selector');
        if (selector) {
            selector.value = index;
        }

        // Display the conversation
        this.displayConversation();
        
        // Set current line to first learner line
        this.setFirstLearnerLine();

        // Auto-advance: first line should stay longer (6s) for every new conversation
        if (this.autoAdvanceEnabled) {
            this._scheduleAutoAdvance(this.autoAdvanceInitialDelayMs);
        }
        this._syncAutoAdvanceButton();
        
        // Update navigation buttons
        this.updateNavigationButtons();
    }

    displayConversation() {
        const scriptText = document.getElementById('script-text');
        if (!scriptText || this.currentConversationIndex >= this.modifiedDialogue.length) {
            return;
        }

        const conversation = this.modifiedDialogue[this.currentConversationIndex];
        scriptText.innerHTML = this.renderHighlightedDialogue(conversation);
        
        // Update group members after conversation is displayed
        // This ensures we extract names from the rendered HTML
        this.updateGroupMembersForConversation(this.currentConversationIndex);
    }

    renderHighlightedDialogue(dialogue) {
        let lines = dialogue.split('\n');
        
        // Apply conversation length limit if not auto mode
        if (this.conversationLengthMode !== 'auto') {
            const maxLines = this.conversationLengthValue || 10;
            // Count only dialogue lines (lines with colons, excluding titles and conversation numbers)
            let dialogueLineCount = 0;
            const filteredLines = [];
            
            for (let i = 0; i < lines.length; i++) {
                const line = lines[i];
                const trimmedLine = line.trim();
                
                // Keep conversation titles and numbers
                const isConversationNumber = trimmedLine.startsWith('Conversation ') && /^Conversation \d+/.test(trimmedLine);
                const isConversationTitle = trimmedLine.includes('Basic Introduction') || 
                                           (trimmedLine !== '' && !trimmedLine.includes(':') && 
                                            !isConversationNumber && trimmedLine.length > 10 && 
                                            !trimmedLine.match(/^Person \d+:/));
                
                // Check if this is a dialogue line (has colon and is not empty)
                const isDialogueLine = trimmedLine.includes(':') && trimmedLine.length > 0;
                
                if (isConversationNumber || isConversationTitle) {
                    // Always include titles and conversation numbers
                    filteredLines.push(line);
                } else if (isDialogueLine) {
                    // Count dialogue lines
                    if (dialogueLineCount < maxLines) {
                        filteredLines.push(line);
                        dialogueLineCount++;
                    } else {
                        // Stop adding dialogue lines after limit
                        break;
                    }
                } else {
                    // Include other lines (empty lines, etc.) but don't count them
                    if (dialogueLineCount < maxLines) {
                        filteredLines.push(line);
                    }
                }
            }
            
            lines = filteredLines;
        }
        
        return lines.map((line, index) => {
            const isHighlighted = index === this.currentLineIndex;
            const trimmedLine = line.trim();
            
            // Detect "Conversation X" lines (smaller font)
            const isConversationNumber = trimmedLine.startsWith('Conversation ') && /^Conversation \d+/.test(trimmedLine);
            
            // Detect "Basic Introduction and Greetings" type titles (larger font, bold, underline)
            const isConversationTitle = trimmedLine.includes('Basic Introduction') || 
                                       (trimmedLine !== '' && !trimmedLine.includes(':') && 
                                        !isConversationNumber && trimmedLine.length > 10 && 
                                        !trimmedLine.match(/^Person \d+:/));
            
            // Build class list - always include conversation-line
            let className = 'conversation-line';
            if (isHighlighted) {
                className += ' highlighted-line';
            }
            if (isConversationNumber) {
                className += ' conversation-number';
            } else if (isConversationTitle) {
                className += ' conversation-title';
            }
            
            const id = isHighlighted ? 'highlighted-line' : '';
            
            return `<div class="${className.trim()}" id="${id}">${line}</div>`;
        }).join('');
    }

    setFirstLearnerLine() {
        if (this.currentConversationIndex >= this.modifiedDialogue.length) {
            return;
        }

        const conversation = this.modifiedDialogue[this.currentConversationIndex];
        const lines = conversation.split('\n');
        
        // Find the first line that contains learner-name class
        const firstLearnerLineIndex = lines.findIndex(line => 
            line.includes('learner-name')
        );
        
        this.currentLineIndex = firstLearnerLineIndex >= 0 ? firstLearnerLineIndex : 0;
        this.displayConversation();
        this.scrollToHighlightedLine();
    }

    nextLine(options = {}) {
        if (this.currentConversationIndex >= this.modifiedDialogue.length) {
            return false;
        }

        const conversation = this.modifiedDialogue[this.currentConversationIndex];
        const lines = conversation.split('\n');
        let didAdvance = false;
        
        // Check conversation length limit
        if (this.conversationLengthMode !== 'auto') {
            const scriptText = document.getElementById('script-text');
            if (scriptText) {
                const renderedLines = scriptText.querySelectorAll('.conversation-line');
                const dialogueLines = Array.from(renderedLines).filter((line, idx) => {
                    const text = line.textContent || line.innerText;
                    return text.includes(':') && text.trim().length > 0 && idx <= this.currentLineIndex;
                });
                
                // If we've reached the limit, move to next conversation
                if (dialogueLines.length >= this.conversationLengthValue) {
                    if (this._hasNextConversation()) {
                        this.setCurrentConversation(this.currentConversationIndex + 1);
                        return true;
                    }
                    return false;
                }
            }
        }
        
        if (this.currentLineIndex < lines.length - 1) {
            this.currentLineIndex++;
            this.displayConversation();
            this.scrollToHighlightedLine();
            didAdvance = true;
        }
        
        this.updateNavigationButtons();

        // Manual navigation should restart auto-advance with normal delay (5s)
        if (!options.fromAutoAdvance && this.autoAdvanceEnabled) {
            this.resumeAutoAdvance();
        }

        return didAdvance;
    }

    previousLine() {
        if (this.currentLineIndex > 0) {
            this.currentLineIndex--;
            this.displayConversation();
            this.scrollToHighlightedLine();
        }
        
        this.updateNavigationButtons();

        // Manual navigation should restart auto-advance with normal delay (5s)
        if (this.autoAdvanceEnabled) {
            this.resumeAutoAdvance();
        }
    }

    nextConversation() {
        if (this.currentConversationIndex < this.modifiedDialogue.length - 1) {
            this.setCurrentConversation(this.currentConversationIndex + 1);
        }
    }

    previousConversation() {
        if (this.currentConversationIndex > 0) {
            this.setCurrentConversation(this.currentConversationIndex - 1);
        }
    }

    scrollToHighlightedLine() {
        const highlightedLine = document.getElementById('highlighted-line');
        if (highlightedLine) {
            highlightedLine.scrollIntoView({
                behavior: 'smooth',
                block: 'center'
            });
        }
    }

    updateNavigationButtons() {
        const prevConversationBtn = document.getElementById('prev-conversation-btn');
        const nextConversationBtn = document.getElementById('next-conversation-btn');
        const prevLineBtn = document.getElementById('prev-line-btn');
        const nextLineBtn = document.getElementById('next-line-btn');

        // Conversation navigation
        if (prevConversationBtn) {
            prevConversationBtn.disabled = this.currentConversationIndex <= 0;
        }
        
        if (nextConversationBtn) {
            nextConversationBtn.disabled = this.currentConversationIndex >= this.modifiedDialogue.length - 1;
        }

        // Line navigation
        if (prevLineBtn) {
            prevLineBtn.disabled = this.currentLineIndex <= 0;
        }
        
        if (nextLineBtn && this.currentConversationIndex < this.modifiedDialogue.length) {
            const conversation = this.modifiedDialogue[this.currentConversationIndex];
            const lines = conversation.split('\n');
            nextLineBtn.disabled = this.currentLineIndex >= lines.length - 1;
        }
    }

    setLoading(loading) {
        this.isLoading = loading;
        const scriptText = document.getElementById('script-text');
        
        if (scriptText) {
            if (loading) {
                scriptText.innerHTML = '<div class="loading">Loading dialogue...</div>';
            }
        }
    }

    showError(message) {
        const scriptText = document.getElementById('script-text');
        if (scriptText) {
            scriptText.innerHTML = `
                <div style="text-align: center; color: #ef4444; padding: 2rem;">
                    <h3>Error</h3>
                    <p>${message}</p>
                    <p style="margin-top: 1rem; font-size: 0.9rem; color: #666;">
                        Redirecting to home page in 5 seconds...
                    </p>
                </div>
            `;
        }
    }

    // Public methods
    setLanguage(language) {
        this.currentLanguage = language;
        const languageElement = document.getElementById('current-language');
        if (languageElement) {
            languageElement.textContent = language;
        }
    }

    getCurrentConversation() {
        return this.currentConversationIndex;
    }

    getCurrentLine() {
        return this.currentLineIndex;
    }

    getTotalConversations() {
        return this.modifiedDialogue.length;
    }

    getLearnerNames() {
        return this.learnerNames;
    }

    saveModePreference() {
        const preferences = {
            useGroupedMode: this.useGroupedMode,
            groupSelectionMode: this.groupSelectionMode,
            manualSelectedGroup: this.manualSelectedGroup,
            conversationLengthMode: this.conversationLengthMode,
            conversationLengthValue: this.conversationLengthValue,
            usedParticipants: this.usedParticipants
        };
        
        if (typeof Utils !== 'undefined') {
            Utils.saveToStorage('conversationModePreferences', preferences);
        } else {
            localStorage.setItem('conversationModePreferences', JSON.stringify(preferences));
        }
    }

    loadModePreference() {
        let preferences = {
            useGroupedMode: true,
            groupSelectionMode: 'auto',
            manualSelectedGroup: [],
            conversationLengthMode: 'auto',
            conversationLengthValue: 10,
            usedParticipants: []
        };
        
        if (typeof Utils !== 'undefined') {
            const saved = Utils.getFromStorage('conversationModePreferences', null);
            if (saved) {
                preferences = { ...preferences, ...saved };
            }
        } else {
            const saved = localStorage.getItem('conversationModePreferences');
            if (saved) {
                preferences = { ...preferences, ...JSON.parse(saved) };
            }
        }
        
        this.useGroupedMode = preferences.useGroupedMode;
        this.groupSelectionMode = preferences.groupSelectionMode || 'auto';
        this.manualSelectedGroup = preferences.manualSelectedGroup || [];
        this.conversationLengthMode = preferences.conversationLengthMode || 'auto';
        this.conversationLengthValue = preferences.conversationLengthValue || 10;
        this.usedParticipants = preferences.usedParticipants || [];
        
        // Update UI elements
        const randomMode = document.getElementById('mode-random');
        const groupMode = document.getElementById('mode-group');
        const groupAuto = document.getElementById('group-auto');
        const groupManual = document.getElementById('group-manual');
        const manualPanel = document.getElementById('manual-selection-panel');
        
        if (randomMode && groupMode) {
            if (this.useGroupedMode) {
                groupMode.checked = true;
            } else {
                randomMode.checked = true;
            }
        }
        
        if (groupAuto && groupManual) {
            if (this.groupSelectionMode === 'manual') {
                groupManual.checked = true;
                if (manualPanel) manualPanel.style.display = 'block';
            } else {
                groupAuto.checked = true;
                if (manualPanel) manualPanel.style.display = 'none';
            }
        }
        
        // Set active button for conversation length
        const lengthButtons = document.querySelectorAll('.length-btn');
        const manualLengthInput = document.getElementById('manual-length-input');
        const manualLengthValue = document.getElementById('manual-length-value');
        
        lengthButtons.forEach(btn => {
            const lengthValue = btn.getAttribute('data-length');
            if (this.conversationLengthMode === lengthValue || 
                (this.conversationLengthMode !== 'auto' && 
                 this.conversationLengthMode !== 'manual' && 
                 lengthValue === this.conversationLengthMode)) {
                btn.classList.add('active');
            } else {
                btn.classList.remove('active');
            }
        });
        
        // Show/hide manual input
        if (manualLengthInput) {
            if (this.conversationLengthMode === 'manual') {
                manualLengthInput.style.display = 'block';
                if (manualLengthValue) {
                    manualLengthValue.value = this.conversationLengthValue;
                }
            } else {
                manualLengthInput.style.display = 'none';
            }
        }
    }

    setupModeSelection() {
        const modeBtn = document.getElementById('mode-selection-btn');
        const modeDropdown = document.getElementById('mode-dropdown');
        const applyBtn = document.getElementById('apply-mode-btn');
        const cancelBtn = document.getElementById('cancel-mode-btn');
        const groupManualRadio = document.getElementById('group-manual');
        const groupAutoRadio = document.getElementById('group-auto');
        const manualPanel = document.getElementById('manual-selection-panel');
        const conversationLength = document.getElementById('conversation-length');
        const lengthOptions = document.getElementById('length-options');
        
        // Toggle dropdown
        if (modeBtn && modeDropdown) {
            modeBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                const isVisible = modeDropdown.style.display !== 'none';
                modeDropdown.style.display = isVisible ? 'none' : 'block';
                this.populateManualSelectionList();
            });
            
            // Close dropdown when clicking outside
            document.addEventListener('click', (e) => {
                if (!modeDropdown.contains(e.target) && !modeBtn.contains(e.target)) {
                    modeDropdown.style.display = 'none';
                }
            });
        }
        
        // Manual/Auto selection toggle
        if (groupManualRadio && groupAutoRadio && manualPanel) {
            groupManualRadio.addEventListener('change', () => {
                if (groupManualRadio.checked) {
                    manualPanel.style.display = 'block';
                    this.groupSelectionMode = 'manual';
                    // Refresh the manual selection list to show current state
                    this.populateManualSelectionList();
                }
            });
            
            groupAutoRadio.addEventListener('change', () => {
                if (groupAutoRadio.checked) {
                    manualPanel.style.display = 'none';
                    this.groupSelectionMode = 'auto';
                    this.manualSelectedGroup = [];
                }
            });
        }
        
        // Conversation length options - button-based selection
        const lengthButtons = document.querySelectorAll('.length-btn');
        const manualLengthInput = document.getElementById('manual-length-input');
        const manualLengthValue = document.getElementById('manual-length-value');
        
        lengthButtons.forEach(btn => {
            btn.addEventListener('click', (e) => {
                // Remove active class from all buttons
                lengthButtons.forEach(b => b.classList.remove('active'));
                
                // Add active class to clicked button
                btn.classList.add('active');
                
                const lengthValue = btn.getAttribute('data-length');
                
                if (lengthValue === 'auto') {
                    this.conversationLengthMode = 'auto';
                    if (manualLengthInput) manualLengthInput.style.display = 'none';
                } else if (lengthValue === 'manual') {
                    this.conversationLengthMode = 'manual';
                    if (manualLengthInput) manualLengthInput.style.display = 'block';
                    if (manualLengthValue) {
                        this.conversationLengthValue = parseInt(manualLengthValue.value, 10) || 10;
                    }
                } else {
                    // Specific number (4, 8, 12)
                    this.conversationLengthMode = lengthValue;
                    this.conversationLengthValue = parseInt(lengthValue, 10);
                    if (manualLengthInput) manualLengthInput.style.display = 'none';
                }
            });
        });
        
        // Manual input handler
        if (manualLengthValue) {
            manualLengthValue.addEventListener('change', (e) => {
                const value = parseInt(e.target.value, 10);
                if (value && value > 0) {
                    this.conversationLengthValue = value;
                }
            });
            
            manualLengthValue.addEventListener('input', (e) => {
                const value = parseInt(e.target.value, 10);
                if (value && value > 0) {
                    this.conversationLengthValue = value;
                }
            });
        }
        
        // Apply button
        if (applyBtn) {
            applyBtn.addEventListener('click', () => {
                this.applyModeSettings();
                if (modeDropdown) {
                    modeDropdown.style.display = 'none';
                }
            });
        }
        
        // Cancel button
        if (cancelBtn) {
            cancelBtn.addEventListener('click', () => {
                this.resetModeDropdown();
                if (modeDropdown) {
                    modeDropdown.style.display = 'none';
                }
            });
        }
        
        // Update button text when mode radio buttons change (before Apply)
        const randomModeRadio = document.getElementById('mode-random');
        const groupModeRadio = document.getElementById('mode-group');
        
        if (randomModeRadio) {
            randomModeRadio.addEventListener('change', () => {
                if (randomModeRadio.checked) {
                    const modeText = document.getElementById('current-mode-text');
                    if (modeText) {
                        modeText.textContent = 'All Learners';
                    }
                }
            });
        }
        
        if (groupModeRadio) {
            groupModeRadio.addEventListener('change', () => {
                if (groupModeRadio.checked) {
                    const modeText = document.getElementById('current-mode-text');
                    if (modeText) {
                        const groupAuto = document.getElementById('group-auto');
                        const groupManual = document.getElementById('group-manual');
                        const mode = (groupManual && groupManual.checked) ? ' (Manual)' : ' (Auto)';
                        modeText.textContent = `Group Mode${mode}`;
                    }
                }
            });
        }
        
        // Also update when group sub-options change
        if (groupAutoRadio) {
            groupAutoRadio.addEventListener('change', () => {
                if (groupAutoRadio.checked && groupModeRadio && groupModeRadio.checked) {
                    const modeText = document.getElementById('current-mode-text');
                    if (modeText) {
                        modeText.textContent = 'Group Mode (Auto)';
                    }
                }
            });
        }
        
        if (groupManualRadio) {
            groupManualRadio.addEventListener('change', () => {
                if (groupManualRadio.checked && groupModeRadio && groupModeRadio.checked) {
                    const modeText = document.getElementById('current-mode-text');
                    if (modeText) {
                        modeText.textContent = 'Group Mode (Manual)';
                    }
                }
            });
        }
        
        // Load saved preferences
        this.loadModePreference();
        this.updateModeButtonText();
        this.updateGroupPanelVisibility();
        
        // Initialize lucide icons
        if (typeof lucide !== 'undefined') {
            lucide.createIcons();
        }
    }
    
    populateManualSelectionList() {
        const list = document.getElementById('manual-participants-list');
        if (!list || this.learnerNames.length === 0) return;
        
        list.innerHTML = '';
        
        this.learnerNames.forEach((name, index) => {
            const item = document.createElement('div');
            item.className = 'manual-participant-item';
            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.id = `participant-${index}`;
            checkbox.value = name;
            checkbox.addEventListener('change', () => this.updateManualSelection());
            
            // Check if already selected
            if (this.manualSelectedGroup.includes(name)) {
                checkbox.checked = true;
            }
            
            const label = document.createElement('label');
            label.htmlFor = `participant-${index}`;
            label.textContent = name;
            
            item.appendChild(checkbox);
            item.appendChild(label);
            list.appendChild(item);
        });
        
        this.updateManualSelectionCount();
    }
    
    updateManualSelection() {
        const checkboxes = document.querySelectorAll('.manual-participant-item input[type="checkbox"]:checked');
        this.manualSelectedGroup = Array.from(checkboxes).map(cb => cb.value);
        
        // Allow 4 or more participants - no limit
        // Enable all checkboxes so users can select as many as they want (minimum 4)
        document.querySelectorAll('.manual-participant-item input[type="checkbox"]').forEach(cb => {
            cb.disabled = false;
        });
        
        this.updateManualSelectionCount();
    }
    
    updateManualSelectionCount() {
        const countEl = document.getElementById('manual-selection-count');
        if (countEl) {
            const count = this.manualSelectedGroup.length;
            if (count < 4) {
                countEl.textContent = `${count} (minimum 4 required)`;
                countEl.style.color = '#ef4444'; // Red for warning
            } else {
                countEl.textContent = `${count} selected`;
                countEl.style.color = '#667eea'; // Purple for success
            }
        }
    }
    
    applyModeSettings() {
        const randomMode = document.getElementById('mode-random');
        const groupMode = document.getElementById('mode-group');
        const groupAuto = document.getElementById('group-auto');
        const groupManual = document.getElementById('group-manual');
        
        // Get mode selection
        if (randomMode && randomMode.checked) {
            this.useGroupedMode = false;
        } else if (groupMode && groupMode.checked) {
            this.useGroupedMode = true;
            
            // Get group selection mode
            if (groupManual && groupManual.checked) {
                this.groupSelectionMode = 'manual';
                
                // Read current manual selection from checkboxes
                const checkboxes = document.querySelectorAll('.manual-participant-item input[type="checkbox"]:checked');
                this.manualSelectedGroup = Array.from(checkboxes).map(cb => cb.value);
                
                // Validate manual selection - must have at least 4 participants
                if (this.manualSelectedGroup.length < 4) {
                    if (typeof Utils !== 'undefined') {
                        Utils.showToast('Please select at least 4 participants for manual group mode', 'warning');
                    }
                    return;
                }
            } else if (groupAuto && groupAuto.checked) {
                this.groupSelectionMode = 'auto';
                this.manualSelectedGroup = [];
            }
        }
        
        // Get conversation length settings from active button
        const activeLengthBtn = document.querySelector('.length-btn.active');
        const manualLengthValue = document.getElementById('manual-length-value');
        
        if (activeLengthBtn) {
            const lengthValue = activeLengthBtn.getAttribute('data-length');
            
            if (lengthValue === 'auto') {
                this.conversationLengthMode = 'auto';
            } else if (lengthValue === 'manual') {
                this.conversationLengthMode = 'manual';
                if (manualLengthValue) {
                    this.conversationLengthValue = parseInt(manualLengthValue.value, 10) || 10;
                }
            } else {
                // Specific number (4, 8, 12)
                this.conversationLengthMode = lengthValue;
                this.conversationLengthValue = parseInt(lengthValue, 10);
            }
        }
        
        // Reset used participants when changing modes to ensure fair rotation
        this.usedParticipants = [];
        
        this.saveModePreference();
        this.updateModeButtonText();
        this.updateGroupPanelVisibility();
        
        // Reload dialogue with new settings
        if (this.learnerNames.length > 0 && this.originalDialogue) {
            this.processDialogue();
            this.populateConversationSelector();
            this.setCurrentConversation(0);
        }
        
        if (typeof Utils !== 'undefined') {
            Utils.showToast('Mode settings applied successfully', 'success');
        }
    }
    
    resetModeDropdown() {
        // Reset to current settings
        const randomMode = document.getElementById('mode-random');
        const groupMode = document.getElementById('mode-group');
        
        if (this.useGroupedMode) {
            if (groupMode) groupMode.checked = true;
        } else {
            if (randomMode) randomMode.checked = true;
        }
        
        // Reset group selection
        if (this.groupSelectionMode === 'auto') {
            const autoRadio = document.getElementById('group-auto');
            if (autoRadio) autoRadio.checked = true;
        } else {
            const manualRadio = document.getElementById('group-manual');
            if (manualRadio) manualRadio.checked = true;
        }
    }
    
    updateModeButtonText() {
        const modeText = document.getElementById('current-mode-text');
        if (modeText) {
            if (this.useGroupedMode) {
                const mode = this.groupSelectionMode === 'manual' ? ' (Manual)' : ' (Auto)';
                modeText.textContent = `Group Mode${mode}`;
            } else {
                modeText.textContent = 'All Learners';
            }
        }
    }

    updateModeDescription() {
        const description = document.getElementById('mode-description');
        if (description) {
            if (this.useGroupedMode) {
                description.textContent = 'Grouped: 4 people for 4 conversations';
            } else {
                description.textContent = 'All Learners: Participants assigned randomly';
            }
        }
    }

    updateGroupPanelVisibility() {
        const groupPanel = document.getElementById('group-members-panel');
        const wrapper = document.querySelector('.conversation-block-wrapper');
        
        if (groupPanel) {
            // Hide panel in random mode, show in grouped mode
            if (this.useGroupedMode) {
                groupPanel.style.display = 'block';
                if (wrapper) {
                    wrapper.classList.remove('panel-hidden');
                }
            } else {
                // Random mode: Hide panel completely and clear names
                groupPanel.style.display = 'none';
                if (wrapper) {
                    wrapper.classList.add('panel-hidden');
                }
                // Clear the group members list in random mode
                this.clearGroupMembersDisplay();
            }
        }
    }
    
    clearGroupMembersDisplay() {
        const groupMembersList = document.getElementById('group-members-list');
        const groupInfo = document.getElementById('group-info');
        
        if (groupMembersList) {
            const memberItems = groupMembersList.querySelectorAll('.member-item');
            memberItems.forEach(item => {
                item.textContent = '-';
                item.classList.remove('active');
            });
        }
        
        if (groupInfo) {
            groupInfo.textContent = '';
        }
    }

    updateGroupMembersForConversation(conversationIndex) {
        if (!this.useGroupedMode) {
            // In random mode, hide the panel and don't show names
            this.updateGroupPanelVisibility();
            return;
        }

        // In grouped mode, extract names from the current conversation
        // All conversations in the same group use the same 4 people
        if (this.modifiedDialogue && this.modifiedDialogue.length > 0) {
            this._extractGroupNamesForConversation(conversationIndex);
        }
        
        this.updateGroupMembersDisplay();
    }

    _extractGroupNamesForConversation(conversationIndex) {
        // Extract names directly from the currently displayed conversation HTML
        // This ensures we get the exact names that are visible to the user
        const scriptText = document.getElementById('script-text');
        const extractedNames = [];
        const seenNames = new Set();
        
        // Priority 1: Extract from the DOM (what user actually sees)
        if (scriptText && scriptText.innerHTML) {
            const htmlContent = scriptText.innerHTML;
            // Extract all names from the displayed conversation
            const nameMatches = htmlContent.matchAll(/<strong>([^<]+)<\/strong>/g);
            
            for (const match of nameMatches) {
                const name = match[1].trim();
                // Filter out common words that might be in strong tags
                if (name && name.length > 1 && !seenNames.has(name) && 
                    !name.match(/^(Conversation|Person|Basic|Introduction|Greetings)$/i)) {
                    extractedNames.push(name);
                    seenNames.add(name);
                    // Get up to 4 unique names
                    if (extractedNames.length >= 4) break;
                }
            }
        }
        
        // Priority 2: If we didn't get enough names from DOM, try from the stored conversation data
        if (extractedNames.length < 4 && conversationIndex >= 0 && conversationIndex < this.modifiedDialogue.length) {
            const conversation = this.modifiedDialogue[conversationIndex];
            if (conversation) {
                const nameMatches = conversation.matchAll(/<strong>([^<]+)<\/strong>/g);
                
                for (const match of nameMatches) {
                    const name = match[1].trim();
                    if (name && name.length > 1 && !seenNames.has(name) &&
                        !name.match(/^(Conversation|Person|Basic|Introduction|Greetings)$/i)) {
                        extractedNames.push(name);
                        seenNames.add(name);
                        if (extractedNames.length >= 4) break;
                    }
                }
            }
        }
        
        // Priority 3: Try to get from stored map (for grouped mode)
        if (extractedNames.length < 4 && this.useGroupedMode) {
            const conversationsPerGroup = 4;
            const groupIndex = Math.floor(conversationIndex / conversationsPerGroup);
            if (this.groupNamesMap[groupIndex] && this.groupNamesMap[groupIndex].length > 0) {
                // Add any missing names from the map
                for (const name of this.groupNamesMap[groupIndex]) {
                    if (!seenNames.has(name) && extractedNames.length < 4) {
                        extractedNames.push(name);
                        seenNames.add(name);
                    }
                }
            }
        }
        
        if (extractedNames.length > 0) {
            this.currentGroupNames = extractedNames.slice(0, 4);
            // Store in map for future use (grouped mode)
            if (this.useGroupedMode) {
                const conversationsPerGroup = 4;
                const groupIndex = Math.floor(conversationIndex / conversationsPerGroup);
                this.groupNamesMap[groupIndex] = [...this.currentGroupNames];
            }
        }
    }

    updateGroupMembersDisplay() {
        const membersList = document.getElementById('group-members-list');
        const groupInfo = document.getElementById('group-info');
        
        if (!membersList) return;

        // Clear existing members
        const memberItems = membersList.querySelectorAll('.member-item');
        
        if (this.currentGroupNames && this.currentGroupNames.length > 0) {
            // Update existing items or create new ones
            this.currentGroupNames.forEach((name, index) => {
                let item = memberItems[index];
                if (!item) {
                    item = document.createElement('div');
                    item.className = 'member-item';
                    membersList.appendChild(item);
                }
                item.textContent = name;
            });
            
            // Hide extra items if we have fewer than 4
            for (let i = this.currentGroupNames.length; i < memberItems.length; i++) {
                if (memberItems[i]) {
                    memberItems[i].style.display = 'none';
                }
            }
            
            // Show items that should be visible
            for (let i = 0; i < this.currentGroupNames.length; i++) {
                if (memberItems[i]) {
                    memberItems[i].style.display = 'block';
                }
            }
            
            // Update group info
            if (groupInfo) {
                if (this.useGroupedMode) {
                    const conversationsPerGroup = 4;
                    const currentGroup = Math.floor((this.currentConversationIndex || 0) / conversationsPerGroup);
                    const startConv = currentGroup * conversationsPerGroup + 1;
                    const endConv = Math.min((currentGroup + 1) * conversationsPerGroup, this.modifiedDialogue.length);
                    groupInfo.textContent = `Conversations ${startConv}-${endConv}`;
                } else {
                    groupInfo.textContent = 'All learners (random)';
                }
            }
        } else {
            // No group names available
            memberItems.forEach((item, index) => {
                item.textContent = index < 4 ? '-' : '';
            });
            if (groupInfo) {
                groupInfo.textContent = 'No group selected';
            }
        }
    }
}

// Export for use in other modules
if (typeof module !== 'undefined' && module.exports) {
    module.exports = DialoguePage;
} 