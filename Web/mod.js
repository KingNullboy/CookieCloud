(() => {
	'use strict';

	if (window.CookieCloud) {
		console.warn('[Cookie Cloud] Already loaded.');
		return;
	}

	const CookieCloud = {
		apiBase: 'https://api.nullweb.org',
		username: localStorage.getItem('CookieCloudUsername') || null,

		revision: null,
		exists: false,

		ready: false,
		startupChecked: false,
		loadingCloud: false,

		uploading: false,
		pendingSave: null,
		uploadTimer: null,

		// API communication (HttpOnly session cookie)
		async request(endpoint, options = {}) {
			console.log('[Cookie Cloud] API request:', endpoint);

			const response = await fetch(this.apiBase + endpoint, {
				...options,
				credentials: 'include',
				headers: {
					...(options.body ? { 'Content-Type': 'application/json' } : {}),
					...options.headers
				}
			});

			const data = await response.json().catch(() => ({}));

			if (response.status === 401) {
				this.username = null;
				this.ready = false;
				localStorage.removeItem('CookieCloudUsername');
				const err = new Error('Session expired. Please log in.');
				err.status = 401;
				throw err;
			}

			if (response.status === 403) {
				const err = new Error(data.msg || 'Account banned or access denied.');
				err.status = 403;
				throw err;
			}

			if (!response.ok) {
				const error = new Error(data.msg || data.error || 'API request failed.');
				error.status = response.status;
				error.data = data;
				throw error;
			}

			return data;
		},

		// Custom Login Modal
		promptLogin() {
			return new Promise((resolve) => {
				const existing = document.getElementById('cookieCloudLoginModal');
				if (existing) existing.remove();

				const overlay = document.createElement('div');
				overlay.id = 'cookieCloudLoginModal';
				overlay.style.cssText = `
					position: fixed;
					inset: 0;
					z-index: 1000000;
					background: rgba(0, 0, 0, 0.8);
					display: flex;
					align-items: center;
					justify-content: center;
					font-family: Arial, sans-serif;
				`;

				overlay.innerHTML = `
					<div style="
						background: #1b1b1b;
						color: #fff;
						padding: 24px;
						border: 2px solid #666;
						border-radius: 8px;
						width: 340px;
						max-width: 90%;
						box-shadow: 0 8px 32px rgba(0,0,0,0.85);
					">
						<h2 style="margin: 0 0 8px 0;">Cookie Cloud Login</h2>
						<p style="margin: 0 0 16px 0; font-size: 13px; color: #bbb;">
							Sign in with your NullWeb account to sync your save.
						</p>
						<label style="display:block; font-size:12px; margin-bottom:4px;">Username</label>
						<input id="ccLoginUser" type="text" autocomplete="username" style="
							width: 100%;
							box-sizing: border-box;
							padding: 8px;
							margin-bottom: 12px;
							background: #111;
							color: #fff;
							border: 1px solid #555;
							border-radius: 4px;
						">
						<label style="display:block; font-size:12px; margin-bottom:4px;">Password</label>
						<input id="ccLoginPass" type="password" autocomplete="current-password" style="
							width: 100%;
							box-sizing: border-box;
							padding: 8px;
							margin-bottom: 12px;
							background: #111;
							color: #fff;
							border: 1px solid #555;
							border-radius: 4px;
						">
						<p id="ccLoginError" style="
							margin: 0 0 12px 0;
							font-size: 12px;
							color: #ff5555;
							min-height: 16px;
						"></p>
						<div style="display:flex; gap:8px;">
							<button id="ccLoginSubmit" style="
								flex: 1;
								padding: 10px;
								cursor: pointer;
								background: #2f6fed;
								color: #fff;
								border: none;
								border-radius: 4px;
								font-weight: bold;
							">Login</button>
							<button id="ccLoginCancel" style="
								padding: 10px 14px;
								cursor: pointer;
								background: #333;
								color: #ccc;
								border: 1px solid #555;
								border-radius: 4px;
							">Skip</button>
						</div>
					</div>
				`;

				document.body.appendChild(overlay);

				const userInput = document.getElementById('ccLoginUser');
				const passInput = document.getElementById('ccLoginPass');
				const errorBox = document.getElementById('ccLoginError');
				const submitBtn = document.getElementById('ccLoginSubmit');
				const cancelBtn = document.getElementById('ccLoginCancel');

				userInput.focus();

				const handleSubmit = async () => {
					const username = userInput.value.trim();
					const password = passInput.value;

					if (!username || !password) {
						errorBox.textContent = 'Username and password are required.';
						return;
					}

					submitBtn.disabled = true;
					submitBtn.textContent = 'Logging in...';
					errorBox.textContent = '';

					try {
						await this.login(username, password);
						overlay.remove();
						resolve(true);
					} catch (err) {
						errorBox.textContent = err.message;
						submitBtn.disabled = false;
						submitBtn.textContent = 'Login';
					}
				};

				submitBtn.addEventListener('click', handleSubmit);
				passInput.addEventListener('keypress', (e) => {
					if (e.key === 'Enter') handleSubmit();
				});
				cancelBtn.addEventListener('click', () => {
					overlay.remove();
					resolve(false);
				});
			});
		},

		// Login via /auth/login
		async login(username, password) {
			const data = await this.request('/auth/login', {
				method: 'POST',
				body: JSON.stringify({ username, password })
			});

			this.username = data.username || username;
			localStorage.setItem('CookieCloudUsername', this.username);
		},

		// Logout via /auth/logout
		async logout() {
			clearTimeout(this.uploadTimer);
			this.uploadTimer = null;
			this.pendingSave = null;

			try {
				await fetch(this.apiBase + '/auth/logout', {
					method: 'POST',
					credentials: 'include'
				});
			} catch {
				// Ignore network errors on logout
			}

			this.username = null;
			this.revision = null;
			this.exists = false;
			this.ready = false;
			this.startupChecked = false;
			localStorage.removeItem('CookieCloudUsername');
			Game.Notify('Cookie Cloud', 'Logged out.', [2, 3]);
		},

		// Get cloud save information
		async refreshStatus() {
			const status = await this.request('/cookie/status');
			this.exists = status.exists;
			this.revision = status.revision;
			return status;
		},

		// Get local save
		getLocalSave() {
			const save = Game.WriteSave(1);
			if (typeof save !== 'string' || !save.length) {
				throw new Error('Cookie Clicker produced an invalid save.');
			}
			return save;
		},

		// Upload save snapshot
		async uploadSnapshot(saveData, expectedRevision) {
			return await this.request('/cookie/save', {
				method: 'PUT',
				body: JSON.stringify({ saveData, expectedRevision })
			});
		},

		// Apply cloud save
		async loadCloudSave(saveData, revision) {
			this.loadingCloud = true;
			try {
				Game.LoadSave(saveData);
			} finally {
				this.loadingCloud = false;
			}
			this.revision = revision;
			this.exists = true;
		},

		// Initial synchronization
		async startupSync() {
			console.log('[Cookie Cloud] startupSync called');

			if (this.startupChecked) {
				return;
			}

			this.startupChecked = true;

			try {
				const me = await this.request('/cookie/me');
				this.username = me.username;
				localStorage.setItem('CookieCloudUsername', this.username);

				const status = await this.refreshStatus();
				console.log('[Cookie Cloud] Cloud status:', status);

				if (status.exists) {
					console.log('[Cookie Cloud] Cloud save found.');
					const cloud = await this.request('/cookie/save');
					const rawSave = cloud.saveData ?? cloud.save_data;

					await this.loadCloudSave(rawSave, cloud.revision);

					console.log('[Cookie Cloud] Loaded cloud revision', this.revision);
					Game.Notify('Cookie Cloud', 'Cloud save loaded successfully!', [2, 3]);
				} else {
					console.log('[Cookie Cloud] No cloud save. Uploading local save.');
					const localSave = this.getLocalSave();
					const result = await this.uploadSnapshot(localSave, 0);

					this.revision = result.revision ?? 1;
					this.exists = true;

					console.log('[Cookie Cloud] Created cloud save, revision', this.revision);
					Game.Notify('Cookie Cloud', 'Cloud save created successfully!', [2, 3]);
				}

				this.ready = true;
			} catch (error) {
				console.error('[Cookie Cloud] Startup synchronization failed:', error);

				if (error.status === 401) {
					this.startupChecked = false;
					const loggedIn = await this.promptLogin();
					if (loggedIn) {
						return this.startupSync();
					}
					return;
				}

				Game.Notify('Cookie Cloud', 'Startup synchronization failed. Check the console.', [3, 5]);
				this.ready = false;
			}
		},

		// Debounced uploads
		scheduleUpload() {
			if (!this.ready || this.loadingCloud) return;

			this.pendingSave = this.getLocalSave();
			clearTimeout(this.uploadTimer);

			this.uploadTimer = setTimeout(() => {
				this.uploadTimer = null;
				this.processQueue();
			}, 2000);
		},

		// Process uploads sequentially
		async processQueue() {
			if (this.uploading || !this.ready) return;
			this.uploading = true;

			try {
				while (this.pendingSave !== null && this.ready) {
					const saveData = this.pendingSave;
					this.pendingSave = null;

					if (this.revision === null) {
						await this.refreshStatus();
					}

					try {
						const expected = this.revision;
						const result = await this.uploadSnapshot(saveData, expected);

						this.revision = result.revision ?? (expected + 1);
						this.exists = true;

						console.log('[Cookie Cloud] Uploaded revision', this.revision);
					} catch (error) {
						if (error.status === 409) {
							await this.resolveConflict(saveData);
						} else {
							throw error;
						}
					}
				}
			} catch (error) {
				console.error('[Cookie Cloud] Upload failed:', error);
				alert('Cookie Cloud upload failed:\n\n' + error.message);
			} finally {
				this.uploading = false;
				if (this.pendingSave !== null && this.ready) {
					this.processQueue();
				}
			}
		},

		// Resolve revision conflict
		async resolveConflict(localSave) {
			console.warn('[Cookie Cloud] Revision conflict detected.');

			const cloud = await this.request('/cookie/save');
			const rawSave = cloud.saveData ?? cloud.save_data;

			const overwrite = confirm(
				'Your cloud save is newer than your local save.\n\n' +
				'Cloud revision: ' + cloud.revision + '\n\n' +
				'OK: Overwrite the cloud save with your local game.\n\n' +
				'Cancel: Load the newer cloud save.'
			);

			if (overwrite) {
				const result = await this.uploadSnapshot(localSave, cloud.revision);
				this.revision = result.revision ?? (cloud.revision + 1);
				this.exists = true;
				console.log('[Cookie Cloud] Overwrote cloud save. Revision:', this.revision);
			} else {
				this.pendingSave = null;
				await this.loadCloudSave(rawSave, cloud.revision);
				console.log('[Cookie Cloud] Loaded newer cloud revision', this.revision);
			}
		},

		// Install Cookie Clicker hooks
		installHooks() {
			const originalWriteSave = Game.WriteSave;
			Game.WriteSave = function (type) {
				const result = originalWriteSave.apply(this, arguments);
				if (typeof type === 'undefined') {
					CookieCloud.scheduleUpload();
				}
				return result;
			};

			const originalLoadSave = Game.LoadSave;
			Game.LoadSave = function (data, ignoreVersionIssues) {
				const result = originalLoadSave.apply(this, arguments);
				if (!CookieCloud.loadingCloud && !CookieCloud.startupChecked) {
					setTimeout(() => {
						CookieCloud.startupSync();
					}, 0);
				}
				return result;
			};
		},

		// Initialization
		async init() {
			console.log('[Cookie Cloud] Initializing.');

			// Check if an existing session cookie is already valid before prompting
			try {
				const me = await this.request('/cookie/me');
				this.username = me.username;
				localStorage.setItem('CookieCloudUsername', this.username);
			} catch {
				const loggedIn = await this.promptLogin();
				if (!loggedIn) {
					console.log('[Cookie Cloud] Setup skipped.');
					return;
				}
			}

			this.installHooks();

			if (Game.ready && !this.startupChecked) {
				setTimeout(() => {
					this.startupSync();
				}, 1500);
			}

			console.log('[Cookie Cloud] Initialized.');
		}
	};

	window.CookieCloud = CookieCloud;

	function waitForGame() {
		if (
			typeof Game !== 'undefined' &&
			Game.WriteSave &&
			Game.LoadSave &&
			Game.Notify
		) {
			CookieCloud.init();
			return;
		}
		setTimeout(waitForGame, 250);
	}

	waitForGame();
})();