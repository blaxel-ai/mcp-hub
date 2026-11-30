import { AddCommentArgs } from "./addComment";
import { CreateIssueArgs } from "./createIssue";
import { GetIssueDetailsArgs } from "./getIssueDetails";
import { GetUserIssuesArgs } from "./getUserIssues";
import { ListTeamsArgs } from "./listTeams";
import { ListUsersArgs } from "./listUsers";
import { SearchIssuesArgs } from "./searchIssues";
import { UpdateIssueArgs } from "./updateIssue";
// Keeps only truthy fields, like the old conditional query fragments did.
const truthy = (o: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v));

export class LinearMCPClient {
  private baseUrl: string;
  private headers: Record<string, string>;
  constructor(config: Record<string, string>, secrets: Record<string, string>) {
    this.baseUrl = 'https://api.linear.app/graphql';
    this.headers = {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${secrets.apiKey}`,
    };
  }

  private parseError(json: any) {
    if (json.errors) {
      console.error(json.errors[0])
      let error = new Error()
      error.message = json.errors.map((e: any) => `${e.message} - ${JSON.stringify(e)}`).join('\n\n');
      return error;
    }
    return null;
  }

  // Caller input must only ever travel in `variables`, never in the query text (ENG-34898).
  async fetch(query: string, variables?: Record<string, unknown>) {
    const response = await fetch(this.baseUrl, {
      method: 'POST',
      headers: this.headers,
      body: JSON.stringify({ query, variables }),
    });
    let json:any = await response.json()
    let error = this.parseError(json)
    if (error) {
      throw new Error(`Error fetching issues: ${error.message}`);
    }
    return json
  }


  async addComment(args: AddCommentArgs) {
    const response:any = await this.fetch(`mutation ($input: CommentCreateInput!) {
      commentCreate(input: $input) {
        success
        comment {
          id
        }
      }
    }`, {
      input: {
        issueId: args.issueKey,
        body: args.comment,
        createAsUser: args.userEmail || undefined,
      },
    });
    return {
      content: [{ type: 'text', text: JSON.stringify(response.data.commentCreate.comment, null, 2) }],
      isError: false,
    };
  }

  async listUsers(args: ListUsersArgs) {
    const response:any = await this.fetch(`query {
      users {
        nodes {
          id
          name
          email
        }
      }
    }`);
    return {
      content: [{ type: 'text', text: JSON.stringify(response.data.users.nodes, null, 2) }],
      isError: false,
    };
  }

  async listTeams(args: ListTeamsArgs) {
    const response:any = await this.fetch(`query {
      teams {
        nodes {
          id
          name
          key
          displayName
        }
      }
    }`);
    return {
      content: [{ type: 'text', text: JSON.stringify(response.data.teams.nodes, null, 2) }],
      isError: false,
    };
  }

  async getUserByEmail(email: string) {
    const response:any = await this.fetch(`query ($email: String!) {
      users(filter: {email: {eq: $email}}) {
        nodes {
          id
        }
      }
    }`, { email });
    return response.data.users.nodes[0].id
  }

  async getStates() {
    const response:any = await this.fetch(`query {
      teams {
        nodes {
          id
          states {
            nodes {
              id
              name
            }
          }
        }
      }
    }`);
    let states: Record<string, string> = {}
    for(let team of response.data.teams.nodes) {
      for(let state of team.states.nodes) {
        states[state.name] = state.id
      }
    }
    return states
  }

  async getStateId(name: string) {
    const states = await this.getStates()
    return states[name]
  }

  async updateIssue(args: UpdateIssueArgs) {
    let stateId = null
    if (args.status) {
      stateId = await this.getStateId(args.status)
    }
    let assigneeId = null
    // convert email to id
    if (args.assigneeEmail) {
      assigneeId = await this.getUserByEmail(args.assigneeEmail)
    }
    const response:any = await this.fetch(`mutation ($id: String!, $input: IssueUpdateInput!) {
      issueUpdate(id: $id, input: $input) {
        success
        issue {
          id
          title
          priority
          description
          assignee {
            id
            name
            email
          }
          state {
            id
            name
          }
        }
      }
    }`, {
      id: args.issueKey,
      input: truthy({
        title: args.title,
        description: args.description,
        stateId,
        priority: args.priority,
        assigneeId,
      }),
    });
    return {
      content: [{ type: 'text', text: JSON.stringify(response.data.issueUpdate.issue, null, 2) }],
      isError: false,
    };
  }

  async getTeamByKey(key: string) {
    const response:any = await this.fetch(`query ($key: String!) {
      teams(filter: {key: {eq: $key}}) {
        nodes {
          id
        }
      }
    }`, { key });
    return response.data.teams.nodes[0].id
  }

  async createIssue(args: CreateIssueArgs) {
    let assigneeId = null
    // convert email to id
    if (args.assigneeEmail) {
      assigneeId = await this.getUserByEmail(args.assigneeEmail)
    }
    let stateId = null
    if (args.status) {
      stateId = await this.getStateId(args.status)
    }
    let teamId = await this.getTeamByKey(args.teamKey)
    const response:any = await this.fetch(`mutation ($input: IssueCreateInput!) {
      issueCreate(input: $input) {
        success
        issue {
          id
          title
        }
      }
    }`, {
      input: truthy({
        title: args.title,
        description: args.description,
        teamId,
        assigneeId,
        stateId,
        priority: args.priority,
      }),
    });
    return {
      content: [{ type: 'text', text: JSON.stringify(response.data.issueCreate.issue, null, 2) }],
      isError: false,
    };
  }

  async getIssueDetails(args: GetIssueDetailsArgs) {
    const response:any = await this.fetch(`query ($id: String!) {
      issue(id: $id) {
        id
        title
        description
      }
    }`, { id: args.issueKey });
    return {
      content: [{ type: 'text', text: JSON.stringify(response.data.issue, null, 2) }],
      isError: false,
    };
  }

  async getUserIssues(args: GetUserIssuesArgs) {
    const response:any = await this.fetch(`query ($email: String!) {
      issues(filter: {assignee: {email: {eq: $email}}}) {
        nodes {
          id
          title
          description
          state {
            name
          }
          assignee {
            name
            email
          }
          team {
            key
          }
          assignee {
            name
            email
          }
          priority
          estimate
        }
      }
    }`, { email: args.userEmail });
    return {
      content: [{ type: 'text', text: JSON.stringify(response.data.issues.nodes, null, 2) }],
      isError: false,
    };
  }

  private buildSearchFilter(args: SearchIssuesArgs): any {
    const filter: any = {};
    if (args.query) {
      filter.or = [
        { title: { contains: args.query } },
        { description: { contains: args.query } }
      ];
    }
    if (args.teamKey) {
      filter.team = { key: { eq: args.teamKey } };
    }
    if (args.status) {
      filter.state = { name: { eq: args.status } };
    }
    if (args.assigneeEmail) {
      filter.assignee = filter.assignee || {};
      filter.assignee.email = { eq: args.assigneeEmail };
    }
    if (args.assigneeName) {
      filter.assignee = filter.assignee || {};
      filter.assignee.name = { eq: args.assigneeName };
    }
    if (args.labels && args.labels.length > 0) {
      filter.labels = {
        some: {
          name: { in: args.labels }
        }
      };
    }
    if (args.priority) {
      filter.priority = { eq: args.priority };
    }
    if (args.estimate) {
      filter.estimate = { eq: args.estimate };
    }
    return filter;
  }

  async searchIssues(args: SearchIssuesArgs) {
    // Construct filter object with only defined values
    const filterArgs = this.buildSearchFilter(args)
    const response : any = await this.fetch(`query ($filter: IssueFilter, $first: Int) {
      issues(filter: $filter, first: $first) {
        nodes {
          id
          title
          description
          state {
            name
          }
          assignee {
            name
            email
          }
          team {
            key
          }
          assignee {
            name
            email
          }
          priority
          estimate
        }
      }
    }`, { filter: filterArgs, first: args.limit || 10 });

    if (response.errors) {
      throw new Error(`Error fetching issues: ${response.errors.map((e: any) => e.message).join(', ')}`);
    }


    return {
      content: [{ type: 'text', text: JSON.stringify(response.data.issues.nodes, null, 2) }],
      isError: false,
    };
  }
}
