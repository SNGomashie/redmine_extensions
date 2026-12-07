# frozen_string_literal: true

# Demo data for the development and CI Redmine. Run by the redmine-seed service:
#   rails runner /seed/seed.rb
# Idempotent: settings are re-applied every run; the demo project is created only once.
#
# It covers what the REST API cannot set up: the REST setting, the admin password-change flag, backdated
# closed issues. End-to-end tests create their own projects and issues through REST.
#
# Logins: admin/admin (administrator), alice/alice-password and bob/bob-password (Developer),
# carol/carol-password (Reporter: can view, cannot edit issues). Group "Team Blue" = alice + bob.

if Tracker.none?
  Redmine::DefaultData::Loader.load('en')
  puts 'loaded default data'
end

Setting.rest_api_enabled = '1'
Setting.issue_group_assignment = '1'
Setting.default_language = 'en'

admin = User.find_by!(login: 'admin')
# A fresh Redmine forces admin to change the password at first login, which also redirects /my/api_key.
admin.update_columns(must_change_passwd: false) if admin.must_change_passwd?
User.current = admin

def demo_user(login, firstname)
  User.find_by(login: login) || User.create!(
    login: login, firstname: firstname, lastname: 'Demo', mail: "#{login}@example.test",
    password: "#{login}-password", password_confirmation: "#{login}-password", status: User::STATUS_ACTIVE,
    language: 'en'
  )
end

alice = demo_user('alice', 'Alice')
bob = demo_user('bob', 'Bob')
carol = demo_user('carol', 'Carol')

group = Group.find_by(lastname: 'Team Blue') || Group.create!(lastname: 'Team Blue')
[alice, bob].each { |u| group.users << u unless group.users.include?(u) }

# Builds the demo project in one transaction: a failed run leaves no half-built project behind.
def create_demo_project(admin, alice, bob, carol, group)
  ActiveRecord::Base.transaction do
    developer = Role.find_by!(name: 'Developer')
    reporter = Role.find_by!(name: 'Reporter')

    project = Project.create!(
      name: 'Boards Demo', identifier: 'boards-demo', is_public: true,
      tracker_ids: Tracker.pluck(:id), enabled_module_names: Redmine::AccessControl.available_project_modules.map(&:to_s)
    )
    [admin, alice, bob, group].each { |p| Member.create!(project: project, principal: p, roles: [developer]) }
    Member.create!(project: project, principal: carol, roles: [reporter])

    today = Date.current
    sprints = (1..3).map do |i|
      Version.create!(project: project, name: "Sprint #{i}", status: 'open', effective_date: today + (i * 14))
    end
    categories = %w[Frontend Backend Docs].map { |name| IssueCategory.create!(project: project, name: name) }

    open_statuses = IssueStatus.where(is_closed: false).sorted.to_a
    closed_status = IssueStatus.where(is_closed: true).sorted.first
    priorities = IssuePriority.active.to_a
    activity = TimeEntryActivity.active.first
    assignees = [nil, admin, alice, bob, group]

    subjects = [
      'Login page redesign', 'Export board as CSV', 'Fix timezone in due dates', 'Add card colors',
      'Swimlanes by assignee', 'WIP limit warning', 'Burndown chart', 'Sprint planning view',
      'Keyboard shortcuts', 'Card quick edit', 'Archive done column', 'Board filters',
      'REST API for boards', 'Mobile layout', 'Story points field', 'Drag between sprints',
      'Backlog ordering', 'Email on column change', 'Board permissions', 'Column collapse',
      'Avatar on cards', 'Due date badges', 'Blocked flag', 'Sub-task progress',
      'Bulk move cards', 'Board settings page', 'Search on board', 'Velocity report'
    ]
    subjects.each_with_index do |subject, i|
      author = i.even? ? admin : alice
      User.current = author
      issue = Issue.create!(
        project: project, tracker: project.trackers[i % project.trackers.size], author: author, subject: subject,
        description: i % 3 == 0 ? nil : "#{subject}.\n\nDetails for the demo board: what to build and why.",
        status: open_statuses[i % open_statuses.size], priority: priorities[i % priorities.size],
        assigned_to: assignees[i % assignees.size], fixed_version: [nil, *sprints][i % 4],
        category: [nil, *categories][i % 4], start_date: today - 10 - (i % 5),
        due_date: i % 5 == 0 ? today - 2 : (i % 5 == 1 ? nil : today + i),
        done_ratio: (i % 11) * 10, estimated_hours: [nil, 1, 2, 3, 5, 8][i % 6]
      )
      next unless i % 4 == 0

      TimeEntry.create!(project: project, issue: issue, user: admin, hours: 1.5, spent_on: today, activity: activity)
    end
    User.current = admin

    # Closed issues; their closing dates are set below, on every run.
    ['Closed recently', 'Closed long ago'].each do |subject|
      Issue.create!(project: project, tracker: project.trackers.first, author: admin, subject: subject,
                    status: closed_status, priority: priorities.first, assigned_to: bob)
    end
    puts "created boards-demo: #{project.issues.count} issues, #{sprints.size} versions"
  end
end

if Project.exists?(identifier: 'boards-demo')
  puts 'boards-demo already exists; settings re-applied'
else
  create_demo_project(admin, alice, bob, carol, group)
end

# Re-applied on every run, relative to today, so the persistent database keeps one closed issue inside the
# board's 14-day window and one outside it. After the commit: callbacks at commit time reset closed_on.
project = Project.find_by!(identifier: 'boards-demo')
{ 'Closed recently' => 3, 'Closed long ago' => 30 }.each do |subject, days|
  project.issues.where(subject: subject).update_all(closed_on: days.days.ago, updated_on: days.days.ago)
end
