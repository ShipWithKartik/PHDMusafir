const User = require('../models/User');
const Story = require('../models/Story');

// POST /api/users/bookmark/:storyId
exports.toggleBookmark = async (req, res) => {
  try {
    const { storyId } = req.params; // format already checked by validateIds

    const user = await User.findById(req.user._id);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    const isBookmarked = user.bookmarks.some((id) => id.toString() === storyId);

    if (isBookmarked) {
      // Remove bookmark (allowed even if the story has since been deleted)
      user.bookmarks = user.bookmarks.filter((id) => id.toString() !== storyId);
    } else {
      // Only real stories can be bookmarked
      const exists = await Story.exists({ _id: storyId });
      if (!exists) {
        return res.status(404).json({ success: false, message: 'Story not found' });
      }
      user.bookmarks.push(storyId);
    }

    await user.save();

    res.status(200).json({
      success: true,
      message: isBookmarked ? 'Bookmark removed' : 'Bookmark added',
      bookmarks: user.bookmarks,
    });
  } catch (error) {
    console.error('Error toggling bookmark:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// GET /api/users/bookmarks
exports.getBookmarks = async (req, res) => {
  try {
    const user = await User.findById(req.user._id).populate('bookmarks');
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    res.status(200).json({
      success: true,
      // populate() leaves null for stories deleted outside the normal flow — drop them
      bookmarks: user.bookmarks.filter(Boolean),
    });
  } catch (error) {
    console.error('Error fetching bookmarks:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};
