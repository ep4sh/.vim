local lazypath = vim.fn.stdpath 'data' .. '/lazy/lazy.nvim'
if not vim.loop.fs_stat(lazypath) then
  vim.fn.system {
    'git',
    'clone',
    '--filter=blob:none',
    'https://github.com/folke/lazy.nvim.git',
    '--branch=stable', -- latest stable release
    lazypath,
  }
end
vim.opt.rtp:prepend(lazypath)

require('lazy').setup({

  {
    "mfussenegger/nvim-dap",

    dependencies = {
        "rcarriga/nvim-dap-ui",
        "theHamsta/nvim-dap-virtual-text",
        "leoluz/nvim-dap-go",
        "nvim-neotest/nvim-nio",
        {
          "jay-babu/mason-nvim-dap.nvim",
          dependencies = "mason.nvim",
          cmd = { "DapInstall", "DapUninstall" },
          opts = {
            automatic_installation = true,
            handlers = {},
            ensure_installed = {},
          },
        },
      },

        config = function(_, opts)
          -- setup dap config by VsCode launch.json file
          -- require("dap.ext.vscode").load_launchjs()
          local dap = require("dap")
          local dapui = require("dapui")
          local dapgo = require("dap-go")

          dapui.setup()
          dapgo.setup()

          dap.listeners.after.event_initialized["dapui_config"] = function()
            dapui.open({})
          end
          dap.listeners.before.event_terminated["dapui_config"] = function()
            dapui.close({})
          end
          dap.listeners.before.event_exited["dapui_config"] = function()
            dapui.close({})
          end
        end,
  },



  -- Git related plugins
  'tpope/vim-fugitive',
  'tpope/vim-rhubarb',

  -- Snippets/Autocompletion
  'rafamadriz/friendly-snippets',
  {
    "L3MON4D3/LuaSnip",
    -- follow latest release.
    version = "2.*", -- Replace <CurrentMajor> by the latest released major (first number of latest release)
    -- install jsregexp (optional!).
    build = "make install_jsregexp"
  },

  -- Detect tabstop and shiftwidth automatically
  'tpope/vim-sleuth',

  -- Go plugin for nvim
  {
    "ray-x/go.nvim",
    dependencies = {  -- optional packages
      "ray-x/guihua.lua",
      "neovim/nvim-lspconfig",
      "nvim-treesitter/nvim-treesitter",
    },
    config = function()
      require("go").setup({
        lsp_gofumpt = true, -- true: set default gofmt in gopls format to gofumpt
        icons = {breakpoint = '🧘', currentpos = '🏃'},  -- setup to `false` to disable icons setup
        fillstruct = 'gopls',  -- set to fillstruct if gopls fails to fill struct
        goimports ='gopls', -- goimports command, can be gopls[default] or either goimports or golines if need to split long lines
        lsp_inlay_hints = {
          enable = false, -- this is the only field apply to neovim > 0.10
        },
      })
    end,
    event = {"CmdlineEnter"},
    ft = {"go", 'gomod'},
    build = ':lua require("go.install").update_all_sync()' -- if you need to install/update all binaries
  },

  { -- LSP Configuration & Plugins
    'neovim/nvim-lspconfig',
    dependencies = {
      -- Automatically install LSPs to stdpath for neovim
      'williamboman/mason.nvim',
      'williamboman/mason-lspconfig.nvim',

      -- Useful status updates for LSP
      -- NOTE: `opts = {}` is the same as calling `require('fidget').setup({})`
      { 'j-hui/fidget.nvim', opts = {} },

      -- Additional lua configuration, makes nvim stuff amazing!
      'folke/neodev.nvim',
    },
  },

  { -- Autocompletion
    'hrsh7th/nvim-cmp',
    dependencies = { 'hrsh7th/cmp-nvim-lsp', 'hrsh7th/cmp-buffer',
                     'hrsh7th/cmp-path', 'hrsh7th/cmp-cmdline',
                     'saadparwaiz1/cmp_luasnip' },
  },

  -- Useful plugin to show you pending keybinds.
  { 'folke/which-key.nvim', opts = {} },
  { -- Adds git releated signs to the gutter, as well as utilities for managing changes
    'lewis6991/gitsigns.nvim',
    opts = {
      -- See `:help gitsigns.txt`
      signs = {
        add = { text = '+' },
        change = { text = '~' },
        delete = { text = '_' },
        topdelete = { text = '‾' },
        changedelete = { text = '~' },
      },
    },
  },

  {
    'catppuccin/nvim',
    priority = 998,
    config = function()
      vim.cmd.colorscheme 'catppuccin'
    end,
  },

  {
    'ellisonleao/gruvbox.nvim',
    priority = 999,
    config = function()
      vim.cmd.colorscheme 'gruvbox'
    end,
  },

  { -- Set lualine as statusline
    'mbbill/undotree',
  },

  -- https://github.com/nvim-pack/nvim-spectre
  {
    'nvim-lua/plenary.nvim',
    'nvim-pack/nvim-spectre'
  },

  { -- Set lualine as statusline
    'nvim-lualine/lualine.nvim',
    -- See `:help lualine.txt`
    opts = {
      options = {
        icons_enabled = false,
        component_separators = '|',
        section_separators = '',
      },
    },
  },

  { "lukas-reineke/indent-blankline.nvim", main = "ibl", opts = {} },

  -- "gc" to comment visual regions/lines
  { 'numToStr/Comment.nvim', opts = {} },

  -- Fuzzy Finder (files, lsp, etc)
  { 'nvim-telescope/telescope.nvim', version = '*', dependencies = { 'nvim-lua/plenary.nvim' } },
  {
    'nvim-telescope/telescope-fzf-native.nvim',
    build = 'make',
    cond = function()
      return vim.fn.executable 'make' == 1
    end,
  },

  { -- Highlight, edit, and navigate code
    'nvim-treesitter/nvim-treesitter',
    dependencies = {
      'nvim-treesitter/nvim-treesitter-textobjects',
    },
    config = function()
      pcall(require('nvim-treesitter.install').update { with_sync = true })
    end,
  },


  {
    "kevalin/mermaid.nvim",
    dependencies = { "nvim-treesitter/nvim-treesitter" },
    config = function()
        require("mermaid").setup()

        -- Install the Tree-sitter parser:
        -- :TSInstall mermaid
    end,
  },

  -- https://github.com/akinsho/git-conflict.nvim
  {'akinsho/git-conflict.nvim', version = "*", config = true},
  { "ziglang/zig.vim" }

}, {})

-- Load custom config
require('ep4sh')
